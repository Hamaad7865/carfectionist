package mu.carfection.pos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mu.carfection.pos.core.data.SendTray
import mu.carfection.pos.ui.theme.Accent
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.CardBg
import mu.carfection.pos.ui.theme.Danger
import mu.carfection.pos.ui.theme.Hairline
import mu.carfection.pos.ui.theme.InsetAlt
import mu.carfection.pos.ui.theme.Success
import mu.carfection.pos.ui.theme.TextMuted
import mu.carfection.pos.ui.theme.TextPrimary

/** The background sends' cards, over the empty middle of the top bar on every screen — clear of
 *  the till's keys and the builder's action bar (core/data/SendTray.kt). */
@Composable
fun SendTrayCards(tray: SendTray, modifier: Modifier = Modifier) {
    val items by tray.items.collectAsState()
    Column(modifier.padding(top = 30.dp), verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        items.takeLast(3).forEach { item ->
            key(item.id) {
                SendCard(item, canRetry = item.canRetry, onRetry = { tray.retry(item.id) }, onDismiss = { tray.dismiss(item.id) })
            }
        }
    }
}

@Composable
private fun key(k: Any, content: @Composable () -> Unit) = androidx.compose.runtime.key(k) { content() }

@Composable
internal fun SendCard(item: SendTray.Item, canRetry: Boolean = true, onRetry: () -> Unit, onDismiss: () -> Unit) {
    val failed = item.state == SendTray.State.FAILED
    Row(
        Modifier.widthIn(min = 300.dp, max = 440.dp)
            .shadow(10.dp, RoundedCornerShape(14.dp))
            .background(CardBg, RoundedCornerShape(14.dp))
            .border(1.dp, if (failed) Danger.copy(alpha = 0.45f) else Hairline, RoundedCornerShape(14.dp))
            // The card is over the screen: a tap on it must never reach the key underneath.
            .pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent().changes.forEach { it.consume() } } }
            .padding(start = 14.dp, end = 8.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        when (item.state) {
            SendTray.State.SENDING -> Spinner(Accent, 18.dp)
            SendTray.State.SENT -> Icon(Icons.Outlined.CheckCircle, null, tint = Success, modifier = Modifier.size(20.dp))
            SendTray.State.FAILED -> Icon(Icons.Outlined.ErrorOutline, null, tint = Danger, modifier = Modifier.size(20.dp))
        }
        Text(
            item.text.removeSuffix(" ✓"),
            color = when (item.state) { SendTray.State.SENT -> Success; SendTray.State.FAILED -> Danger; else -> TextPrimary },
            fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
            maxLines = 2, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false),
        )
        if (failed && canRetry) Box(
            Modifier.height(34.dp).background(Accent, RoundedCornerShape(9.dp)).clickable(onClick = onRetry).padding(horizontal = 12.dp),
            contentAlignment = Alignment.Center,
        ) { Text("Retry", color = mu.carfection.pos.ui.theme.AccentInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp) }
        if (item.state != SendTray.State.SENDING) Box(
            Modifier.size(34.dp).background(InsetAlt, RoundedCornerShape(9.dp)).clickable(onClick = onDismiss),
            contentAlignment = Alignment.Center,
        ) { Icon(Icons.Outlined.Close, "Dismiss", tint = TextMuted, modifier = Modifier.size(18.dp)) }
    }
}

/** The three card states, for checking on a device (PreviewActivity … SendTrayCardsKt.SendTrayPreview). */
@androidx.compose.ui.tooling.preview.Preview(widthDp = 700)
@Composable
internal fun SendTrayPreview() = mu.carfection.pos.ui.theme.CarfectionistPosTheme {
    Column(Modifier.background(mu.carfection.pos.ui.theme.Inset).padding(30.dp), verticalArrangement = Arrangement.spacedBy(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        SendCard(SendTray.Item(1, "a", "Sending 2 quotations by email to test@example.com…", SendTray.State.SENDING), onRetry = {}, onDismiss = {})
        SendCard(SendTray.Item(2, "b", "2 quotes sent by email ✓", SendTray.State.SENT), onRetry = {}, onDismiss = {})
        SendCard(SendTray.Item(3, "c", "Email didn’t go: Could not render the PDF: timed out", SendTray.State.FAILED, canRetry = true), onRetry = {}, onDismiss = {})
    }
}
