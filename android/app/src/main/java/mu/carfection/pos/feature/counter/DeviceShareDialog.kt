package mu.carfection.pos.feature.counter

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import mu.carfection.pos.core.share.PhoneMU
import mu.carfection.pos.core.share.WhatsAppShare
import mu.carfection.pos.ui.FilledInput
import mu.carfection.pos.ui.theme.Accent
import mu.carfection.pos.ui.theme.AccentInk
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.CardBg
import mu.carfection.pos.ui.theme.Condensed
import mu.carfection.pos.ui.theme.Danger
import mu.carfection.pos.ui.theme.Inset
import mu.carfection.pos.ui.theme.InsetAlt
import mu.carfection.pos.ui.theme.TextMuted
import mu.carfection.pos.ui.theme.TextPrimary
import mu.carfection.pos.ui.theme.TextSecondary

/**
 * "Send on WhatsApp" for a shop with [CounterUiState.deviceShare] (the tyre centre): the cashier
 * checks the customer's number, the invoice PDF is saved on this tablet and the WhatsApp app
 * installed here opens on that customer's chat with it attached. The cashier taps Send there.
 *
 * Whether the number is on WhatsApp can't be checked beforehand, and nothing here tries — WhatsApp
 * says "this number isn't on WhatsApp" itself. So when the cashier comes back the dialog stays up
 * with the other ways out (share sheet, a text-only wa.me), and Print / the slip stay on the screen
 * behind it. It never calls the server's WhatsApp send.
 */
@Composable
internal fun DeviceShareDialog(s: CounterUiState, vm: CounterViewModel, target: DeviceShareTarget, onClose: () -> Unit) {
    val context = LocalContext.current
    var phone by remember(target) { mutableStateOf(target.phone) }
    var outcome by remember { mutableStateOf<WhatsAppShare.Outcome?>(null) }
    val digits = PhoneMU.normalize(phone)

    // The PDFs are saved: open WhatsApp once for this share.
    val ready = s.shareReady
    LaunchedEffect(ready) {
        if (ready != null) outcome = WhatsAppShare.open(context, ready.uris, ready.caption, ready.digits)
    }
    // Whatever way the dialog goes, the saved PDFs and the message go with it.
    DisposableEffect(Unit) { onDispose { vm.closeDeviceShare() } }

    Dialog(onDismissRequest = onClose) {
        Column(
            Modifier.widthIn(max = 460.dp).fillMaxWidth(0.94f).background(CardBg, RoundedCornerShape(20.dp)).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("SEND ON WHATSAPP", color = TextPrimary, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, letterSpacing = 1.2.sp)
            Text(
                if (target.ids.size > 1) "Each company’s invoice goes as its own PDF, from this tablet’s WhatsApp."
                else "The invoice goes as a PDF, from this tablet’s WhatsApp.",
                color = TextSecondary, fontFamily = Barlow, fontSize = 14.sp,
            )
            FilledInput(
                value = phone, onValueChange = { phone = it; outcome = null; vm.closeDeviceShare() },
                placeholder = "Customer’s phone, e.g. 5712 3456", modifier = Modifier.fillMaxWidth(), radius = 12.dp, bg = Inset,
            )
            if (digits != null) Text("Will open the chat with +$digits", color = TextMuted, fontFamily = Barlow, fontSize = 12.5.sp)

            val message = s.shareError ?: when (val o = outcome) {
                is WhatsAppShare.Outcome.Opened -> when (o.pkg) {
                    WhatsAppShare.BUSINESS, WhatsAppShare.CONSUMER ->
                        "WhatsApp is open on this customer. Tap Send there. If it says the number isn’t on WhatsApp, use another way below — Print stays on this screen."
                    "wa.me" -> "Opened the message only (no PDF). Tap Send there — Print stays on this screen."
                    else -> "Pick where to send the PDF. Print stays on this screen."
                }
                WhatsAppShare.Outcome.NotInstalled ->
                    "WhatsApp isn’t installed on this tablet. Install WhatsApp Business, or share another way."
                is WhatsAppShare.Outcome.Failed -> "WhatsApp wouldn’t take the invoice (${o.message}). Share another way."
                null -> null
            }
            if (message != null) Text(message, color = if (s.shareError != null || outcome !is WhatsAppShare.Outcome.Opened) Danger else TextSecondary, fontFamily = Barlow, fontSize = 13.5.sp)

            // Other ways out — shown once WhatsApp has been tried, or the share needs a fallback.
            if (outcome != null && ready != null) Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Key("Share another way", Modifier.weight(1f)) { outcome = WhatsAppShare.openChooser(context, ready.uris, ready.caption) }
                Key("Text only (wa.me)", Modifier.weight(1f)) { outcome = WhatsAppShare.openWaMe(context, ready.digits, ready.caption) }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(Modifier.weight(1f).height(52.dp).background(InsetAlt, RoundedCornerShape(14.dp)).clickable(onClick = onClose), contentAlignment = Alignment.Center) {
                    Text(if (outcome != null) "Done" else "Cancel", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                }
                val ok = digits != null && !s.shareBusy
                Box(
                    Modifier.weight(1.4f).height(52.dp).background(if (ok) Accent else InsetAlt, RoundedCornerShape(14.dp))
                        .clickable(enabled = ok) { outcome = null; vm.prepareDeviceShare(target, phone) },
                    contentAlignment = Alignment.Center,
                ) {
                    if (s.shareBusy) mu.carfection.pos.ui.BusyLabel("Getting the PDF…", TextMuted, 16.sp)
                    else Text(
                        if (outcome != null) "Open again" else "Open WhatsApp",
                        color = if (ok) AccentInk else TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp,
                    )
                }
            }
        }
    }
}

@Composable
private fun Key(t: String, modifier: Modifier, onClick: () -> Unit) = Box(
    modifier.height(46.dp).background(InsetAlt, RoundedCornerShape(12.dp)).clickable(onClick = onClick),
    contentAlignment = Alignment.Center,
) { Text(t, color = TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp) }

/**
 * "Email" for a shop with [CounterUiState.deviceShare] (the tyre centre): the cashier checks the
 * customer's address and the server renders each invoice as a PDF and mails it AS the cashier,
 * from the shop's own sender (never the WhatsApp number). The sandbox tenant redirects every send
 * to its nominated test address, whatever is typed here.
 */
@Composable
internal fun EmailInvoiceDialog(s: CounterUiState, vm: CounterViewModel, target: DeviceShareTarget, onClose: () -> Unit) {
    var email by remember(target) { mutableStateOf(target.email) }
    DisposableEffect(Unit) { onDispose { vm.closeEmail() } }
    Dialog(onDismissRequest = onClose) {
        Column(
            Modifier.widthIn(max = 460.dp).fillMaxWidth(0.94f).background(CardBg, RoundedCornerShape(20.dp)).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("EMAIL THE INVOICE", color = TextPrimary, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, letterSpacing = 1.2.sp)
            Text(
                if (target.ids.size > 1) "Each company’s invoice goes as its own PDF." else "The invoice goes as a PDF attachment.",
                color = TextSecondary, fontFamily = Barlow, fontSize = 14.sp,
            )
            FilledInput(
                value = email, onValueChange = { email = it; vm.closeEmail() },
                placeholder = "customer@example.com", modifier = Modifier.fillMaxWidth(), radius = 12.dp, bg = Inset,
            )
            if (s.emailBusy) mu.carfection.pos.ui.SendingLine(
                (if (target.ids.size > 1) "Emailing ${target.ids.size} invoices" else "Emailing the invoice") + " — the PDF takes a few seconds…",
            )
            s.emailDone?.let { mu.carfection.pos.ui.SentLine(it, ok = true) }
            s.emailError?.let { mu.carfection.pos.ui.SentLine(it, ok = false) }
            Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(Modifier.weight(1f).height(52.dp).background(InsetAlt, RoundedCornerShape(14.dp)).clickable(onClick = onClose), contentAlignment = Alignment.Center) {
                    Text(if (s.emailDone != null) "Done" else "Cancel", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                }
                val ok = email.isNotBlank() && !s.emailBusy
                Box(
                    Modifier.weight(1.4f).height(52.dp).background(if (ok) Accent else InsetAlt, RoundedCornerShape(14.dp))
                        .clickable(enabled = ok) { if (vm.emailInvoices(target, email)) onClose() },
                    contentAlignment = Alignment.Center,
                ) {
                    if (s.emailBusy) mu.carfection.pos.ui.BusyLabel("Sending…", TextMuted, 16.sp)
                    else Text(
                        if (s.emailDone != null) "Send again" else "Send email",
                        color = if (ok) AccentInk else TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp,
                    )
                }
            }
        }
    }
}
