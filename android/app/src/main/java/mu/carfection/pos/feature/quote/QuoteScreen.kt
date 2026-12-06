package mu.carfection.pos.feature.quote

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import mu.carfection.pos.core.data.DiscountMode
import mu.carfection.pos.core.data.KindFilter
import mu.carfection.pos.core.money.parseMoneyToCents
import mu.carfection.pos.ui.FlowState
import mu.carfection.pos.ui.FlowStepUi
import mu.carfection.pos.ui.FlowStrip
import mu.carfection.pos.ui.OwnerOverrideDialog
import mu.carfection.pos.ui.withCurrent
import mu.carfection.pos.core.rich.parseRichDoc
import mu.carfection.pos.core.rich.richToPlainText
import mu.carfection.pos.ui.FilledInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import mu.carfection.pos.core.money.AllowanceLineInput
import mu.carfection.pos.core.money.formatMUR
import mu.carfection.pos.core.money.netFromGrossCents
import mu.carfection.pos.core.money.shelfCents
import mu.carfection.pos.core.money.lineAllowanceCents
import mu.carfection.pos.ui.theme.Accent
import mu.carfection.pos.ui.theme.AccentInk
import mu.carfection.pos.ui.theme.AccentLine
import mu.carfection.pos.ui.theme.AccentSoft
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.Warning
import mu.carfection.pos.ui.theme.CardBg
import mu.carfection.pos.ui.theme.Condensed
import mu.carfection.pos.ui.theme.Danger
import mu.carfection.pos.ui.theme.Hairline
import mu.carfection.pos.ui.theme.Inset
import mu.carfection.pos.ui.theme.InsetAlt
import mu.carfection.pos.ui.theme.Mono
import mu.carfection.pos.ui.theme.Plate
import mu.carfection.pos.ui.theme.Success
import mu.carfection.pos.ui.theme.TextMuted
import mu.carfection.pos.ui.theme.TextPrimary
import mu.carfection.pos.ui.theme.TextSecondary
import mu.carfection.pos.ui.theme.Tile

private fun Modifier.card(radius: Int = 16) = this.background(CardBg, RoundedCornerShape(radius.dp)).border(1.dp, Hairline, RoundedCornerShape(radius.dp))

private fun Modifier.dashedBorder(color: Color, radius: Dp, stroke: Dp = 1.5.dp) = this.drawBehind {
    val sw = stroke.toPx(); val r = radius.toPx()
    drawRoundRect(color = color, topLeft = Offset(sw / 2, sw / 2), size = Size(size.width - sw, size.height - sw), cornerRadius = CornerRadius(r, r), style = Stroke(width = sw, pathEffect = PathEffect.dashPathEffect(floatArrayOf(sw * 5, sw * 4))))
}

@Composable
fun QuoteScreen(onGoIntake: () -> Unit, onViewJob: () -> Unit, onGoCheckout: () -> Unit, viewModel: QuoteViewModel = hiltViewModel()) {
    val s by viewModel.state.collectAsState()
    LaunchedEffect(s.mode) { if (s.mode == QuoteMode.LIST) viewModel.loadQuotes() } // refresh list on entry / when returning from builder
    BackHandler(enabled = s.linesOpen) { viewModel.closeLines() }
    BackHandler(enabled = s.billLinesOpen) { viewModel.closeBillLines() }
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().padding(start = 16.dp, top = 14.dp, end = 16.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (s.mode == QuoteMode.LIST) QuoteList(s, viewModel, onGoIntake) else QuoteBuilder(s, viewModel, onViewJob, onGoCheckout)
        }
        if (s.linesOpen && s.mode == QuoteMode.BUILDER) QuoteLinesSheet(s, viewModel)
        if (s.billLinesOpen && s.billOpen) BillLinesSheet(s, viewModel)
    }
    // A deposit was agreed → after signing, go STRAIGHT to Checkout to collect it: the
    // CollectBus request is already latched, so the pad opens on the deposit figure. Leaving
    // the operator on the quote (or making them find a button) is the illogical flow the owner
    // hit. The signed quotation can still be sent later from the quote list.
    LaunchedEffect(s.createdJobId, s.depositPending) {
        // createdJobId is deliberately NOT required: a goods-only quote signs, bills and
        // walks to the pad with no job anywhere — same latched CollectBus request.
        if (s.depositPending && s.takesPayments) { viewModel.clearToast(); onGoCheckout() }
    }
    // Shown right after accepting (createdJobId) AND on demand for any saved quote (sendOpen),
    // so a lost WhatsApp or an "email it too" does not require re-accepting the quote.
    if (!s.depositPending && (s.createdJobId != null || s.sendOpen)) run {
        val jobId = s.createdJobId
        // Accepted, no deposit → offer to send the signed quotation PDF right away (the server
        // renders + delivers it; WhatsApp needs the Meta connection, email the
        // Cloudflare enable — both fail with a clear message until then).
        var email by remember(s.customerEmail) { mutableStateOf(s.customerEmail ?: "") }
        var phone by remember(s.customerPhone) { mutableStateOf(s.customerPhone ?: "") }
        var note by remember { mutableStateOf(SEND_NOTE_PRESETS.first().second) }
        // Which button started the send under way, so only that one spins.
        var via by remember { mutableStateOf<String?>(null) }
        // The send carries on in the background with its own card at the top of the screen
        // (core/data/SendTray), so the window goes the moment it is handed over — as Done does.
        val closeAfterSend = { viewModel.clearToast(); if (jobId != null) viewModel.back() else viewModel.closeSend() }
        // A quote two companies sell goes out as one quote each; one already split resends them all.
        val sendCount = viewModel.companyParts(s).size.takeIf { it > 1 && (s.status == "draft" || s.amending) }
            ?: s.checkoutGroupId?.let { g -> s.quotes.count { it.checkoutGroupId == g } }?.takeIf { it > 1 }
            ?: 1
        val sendLabel = if (sendCount > 1) "Send $sendCount" else "Send"
        Dialog(onDismissRequest = { viewModel.clearToast(); if (jobId != null) viewModel.back() else viewModel.closeSend() }) {
            Column(Modifier.width(470.dp).card().padding(26.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (jobId != null) "Quote accepted" else if (sendCount > 1) "Send $sendCount quotations" else "Send quotation", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, color = TextPrimary)
                Text(
                    when {
                        jobId != null && s.jobs.size > 1 ->
                            "${s.jobs.size} job cards created, one per car. Send the signed quotation to the customer:"
                        jobId != null -> "JOB-${jobId.take(4).uppercase()} created. Send the signed quotation to the customer:"
                        sendCount > 1 && s.status == "draft" -> "These items are sold by $sendCount companies, so the customer gets $sendCount quotations — one from each, with its own number:"
                        sendCount > 1 -> "Send all $sendCount quotations of this visit to the customer — again if they have already had them:"
                        s.status == "draft" -> "Send this quotation to the customer so they can agree to it:"
                        else -> "Send ${s.ref} to the customer — again if they have already had it:"
                    },
                    fontFamily = Barlow, fontSize = 13.sp, color = TextSecondary,
                )
                // Say what sending costs BEFORE they send: the price freezes, and Revise
                // is the way back. Acceptance is still the signature, not this.
                if (jobId == null && s.status == "draft") {
                    Text(
                        "It is still a draft — sending gives it its number and locks the price. The customer can still accept or decline. Use Revise to change it afterwards.",
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = Accent,
                    )
                }

                MiniLabel("MESSAGE")
                Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    SEND_NOTE_PRESETS.forEach { (label, text) ->
                        val on = note == text
                        Box(
                            Modifier.height(30.dp).background(if (on) Accent else Inset, RoundedCornerShape(9.dp)).clickable { note = text }.padding(horizontal = 11.dp),
                            contentAlignment = Alignment.Center,
                        ) { Text(label, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = if (on) AccentInk else TextSecondary) }
                    }
                }
                FilledInput(value = note, onValueChange = { note = it.take(300) }, placeholder = "Message to the customer…", modifier = Modifier.fillMaxWidth(), bg = Inset)

                MiniLabel("EMAIL")
                Row(horizontalArrangement = Arrangement.spacedBy(9.dp), verticalAlignment = Alignment.CenterVertically) {
                    FilledInput(value = email, onValueChange = { email = it }, placeholder = "customer@email.com", modifier = Modifier.weight(1f), bg = Inset)
                    // The spinner sits on the button that was tapped, and only there.
                    Box(
                        Modifier.width(96.dp).height(48.dp).background(Accent, RoundedCornerShape(13.dp))
                            .clickable(enabled = !s.sendBusy && email.isNotBlank()) { via = "email"; if (viewModel.sendToCustomer("email", email, note)) closeAfterSend() },
                        contentAlignment = Alignment.Center,
                    ) {
                        if (s.sendBusy && via == "email") mu.carfection.pos.ui.Spinner(AccentInk)
                        else Text(sendLabel, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = AccentInk)
                    }
                }
                if (s.whatsapp) {
                    MiniLabel("WHATSAPP")
                    Row(horizontalArrangement = Arrangement.spacedBy(9.dp), verticalAlignment = Alignment.CenterVertically) {
                        FilledInput(value = phone, onValueChange = { phone = it }, placeholder = "+230 5XXX XXXX", modifier = Modifier.weight(1f), bg = Inset)
                        Box(Modifier.width(96.dp).height(48.dp).background(Color(0xFF25D366), RoundedCornerShape(13.dp)).clickable(enabled = !s.sendBusy && phone.isNotBlank()) { via = "whatsapp"; if (viewModel.sendToCustomer("whatsapp", phone, note)) closeAfterSend() }, contentAlignment = Alignment.Center) {
                            if (s.sendBusy && via == "whatsapp") mu.carfection.pos.ui.Spinner(Color(0xFF06231A))
                            else Text(sendLabel, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Color(0xFF06231A))
                        }
                    }
                }

                if (s.sendBusy) mu.carfection.pos.ui.SendingLine(
                    (if (sendCount > 1) "Sending $sendCount quotations" else "Sending the quotation") +
                        (if (via == "whatsapp") " on WhatsApp" else " by email") + " — the PDF takes a few seconds…",
                )
                s.sendDone?.let { mu.carfection.pos.ui.SentLine(it, ok = true) }
                s.sendError?.let { mu.carfection.pos.ui.SentLine(it, ok = false) }

                // Match the dismiss handler: leaving the builder is right after ACCEPTING
                // (the job is on the board), wrong after a plain send — the operator is
                // still working on that quote.
                OutlineBtn("Done", Modifier.fillMaxWidth(), 48) {
                    viewModel.clearToast()
                    if (jobId != null) viewModel.back() else viewModel.closeSend()
                }
            }
        }
    }
    s.createdInvoiceRef?.let {
        // Dismiss = leave the builder (parity with the accept dialog) - staying on a
        // just-billed quote left Accept/Bill both tappable again.
        // A draft bill has no number and nothing owed: the dialog names the wait
        // ("Billed on collection") rather than claiming an invoice was issued.
        Dialog(onDismissRequest = { viewModel.clearToast(); viewModel.back() }) {
            Column(Modifier.width(380.dp).card().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(if (s.billed) "Invoice issued" else "Billed on collection", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, color = TextPrimary)
                Text(
                    if (s.billed) "$it — collect it in Checkout."
                    else "The bill stays a draft until they pay — it waits in TO COLLECT for pickup.",
                    fontFamily = Barlow, fontSize = 13.sp, color = TextSecondary,
                )
                FillBtn("Done", Modifier.fillMaxWidth()) { viewModel.clearToast(); viewModel.back() }
            }
        }
    }
    if (s.adhocOpen) AdhocDialog(s, viewModel, s.pricesInclVat)
    if (s.pickerOpen) QuoteCustomerPicker(s, viewModel)
    if (s.confirmDelete) DiscardDraftDialog(s, viewModel)
    if (s.declineOpen) DeclineQuoteDialog(s, viewModel)
    if (s.updateConfirmOpen) UpdateRevisionDialog(s, viewModel)
    if (s.datePickerOpen) StartDatePicker(s, viewModel)
    if (s.timePickerOpen) StartTimePicker(s, viewModel)
    // "Ask the owner": one dialog, either target — see QuoteViewModel.openOverride.
    if (s.overrideTarget != null) {
        val forBill = s.overrideTarget == "bill"
        OwnerOverrideDialog(
            docLabel = if (forBill) "bill" else "quote",
            requestedCents = if (forBill) viewModel.billAllowance(s).actualCents else viewModel.allowance(s).actualCents,
            owners = s.overrideOwners, ownersError = s.overrideOwnersError, ownerId = s.overrideOwnerId,
            pin = s.overridePin, reason = s.overrideReason, amountText = s.overrideAmountText,
            busy = s.overrideBusy, error = s.overrideError, done = s.overrideDone,
            onPickOwner = viewModel::pickOverrideOwner, onPinChange = viewModel::setOverridePin,
            onReasonChange = viewModel::setOverrideReason, onAmountChange = viewModel::setOverrideAmountText,
            onDismiss = viewModel::closeOverrideDialog, onSubmit = viewModel::submitOverride,
        )
    }
}

@Composable
private fun AdhocDialog(s: QuoteState, vm: QuoteViewModel, inclVat: Boolean) {
    var name by remember { mutableStateOf("") }
    var price by remember { mutableStateOf("") }
    // Work or goods. Nothing else can say: a typed-in line has no product behind it, and
    // the answer decides whether the accepted quote puts a car on the jobs board.
    // On a QUOTE it defaults to work — the overwhelming majority of hand-priced lines here
    // are labour. On a BILL it defaults to goods: that box is open because the customer
    // picked something off a shelf.
    var isService by remember { mutableStateOf(!s.billOpen) }
    // Which company bills it, on a shop with several — a typed alignment can be the service
    // company's (no VAT) instead of always landing on the main one.
    var companyId by remember { mutableStateOf(typedLineStartCompany(s.companies, if (s.billOpen) null else s.docCompanyId)) }
    val cents = parseMoneyToCents(price)
    Dialog(onDismissRequest = vm::closeAdhoc) {
        Column(Modifier.width(440.dp).card().padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Ad-hoc line", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, color = TextPrimary)
            Text("A one-off service or product, priced by hand.", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextSecondary)
            // Labelled DESCRIPTION for a long time, which it never was — this is the
            // line's NAME, the words printed in the Item column. A line's description
            // is the block underneath it, edited from the line itself.
            MiniLabel("ITEM NAME")
            FilledInput(value = name, onValueChange = { name = it }, placeholder = "e.g. Headlight restoration", modifier = Modifier.fillMaxWidth(), bg = Inset)
            MiniLabel(if (inclVat) "UNIT PRICE (Rs, incl. VAT)" else "UNIT PRICE (Rs, excl. VAT)")
            FilledInput(value = price, onValueChange = { p -> price = p.filter { it.isDigit() || it == '.' } }, placeholder = "0.00", modifier = Modifier.fillMaxWidth(), bg = Inset)

            MiniLabel("WHAT IS IT")
            Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                listOf(true to "Service — work on the car", false to "Product — goods sold").forEach { (svc, label) ->
                    val on = isService == svc
                    Box(
                        Modifier.weight(1f).height(46.dp)
                            .background(if (on) AccentSoft else Inset, RoundedCornerShape(12.dp))
                            .border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(12.dp))
                            .clickable { isService = svc },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(label, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = if (on) Accent else TextSecondary)
                    }
                }
            }
            Text(
                if (isService) "Accepting this quote will offer to put the car on the jobs board."
                else "Goods only — accepting will not raise a job unless something else on the quote is work.",
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = TextMuted,
            )
            mu.carfection.pos.ui.CompanyPicker(s.companies, companyId, onSelect = { companyId = it })

            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                OutlineBtn("Cancel", Modifier.weight(1f), 52) { vm.closeAdhoc() }
                Box(Modifier.weight(1.4f).height(52.dp).background(if (name.isNotBlank() && cents != null && cents > 0) Accent else InsetAlt, RoundedCornerShape(13.dp)).clickable(enabled = name.isNotBlank() && cents != null && cents > 0) { if (s.billOpen) vm.addAdhocToBill(name, cents ?: 0, isService = isService, companyId = companyId) else vm.addAdhoc(name, cents ?: 0, isService = isService, companyId = companyId) }, contentAlignment = Alignment.Center) {
                    Text("Add line", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = if (name.isNotBlank() && cents != null && cents > 0) AccentInk else TextMuted)
                }
            }
        }
    }
}

/**
 * The bill, before it is issued.
 *
 * A customer having a service walks the shop and finds something they want. It goes here,
 * not on the quotation: the quote is the price agreed for the WORK, frozen the moment they
 * agreed it, and reopening it for a bottle of wax would mean a revision and a fresh
 * signature. The invoice answers a different question — what is this customer taking today.
 *
 * The catalogue stays on the left, so "anything else?" is the same two taps it is at the
 * counter. Quoted lines come across already priced and are not re-priced here.
 */
@Composable
private fun RowScope.BillPanel(s: QuoteState, vm: QuoteViewModel) {
    val t = vm.billTotals(s)
    Column(Modifier.weight(47f).fillMaxHeight().card()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("THE BILL", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, letterSpacing = 1.6.sp, color = TextMuted)
            Spacer(Modifier.weight(1f))
            Text(
                "${s.billLines.size} line${if (s.billLines.size == 1) "" else "s"}",
                fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextSecondary,
            )
            // The basket also holds the running total and the actions, so an editor opened in
            // it has nowhere to unfold — the same squeeze that moved the quote's lines onto a
            // panel of their own. This is the way there.
            if (s.billLines.isNotEmpty()) {
                Spacer(Modifier.width(10.dp))
                Box(
                    Modifier.height(30.dp).background(AccentSoft, RoundedCornerShape(9.dp))
                        .border(1.dp, AccentLine, RoundedCornerShape(9.dp))
                        .clickable { vm.openBillLines() }.padding(horizontal = 11.dp),
                    contentAlignment = Alignment.Center,
                ) { Text("Edit lines →", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = Accent) }
            }
        }
        Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))

        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            if (s.billLines.isEmpty()) {
                Text("Nothing on this bill yet.", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = TextMuted)
            }
            s.billLines.forEachIndexed { i, l ->
                // The ledger's ex-VAT line amount (owner decision, 2026-08-14): the price shows
                // without VAT and the footer's VAT row carries the tax.
                val lineTotal = t.lineExclCents.getOrNull(i) ?: 0L
                // Every line can be changed — the bill says what was actually done, and a
                // quoted line is only where it started (owner's rule, 2026-10-14).
                val quoted = i < s.billQuotedCount
                LineCard(
                    l, i, lineTotal, editable = true, ops = billLineOps(vm),
                    note = if (quoted) "quoted" else "added now",
                    noteColor = if (quoted) TextMuted else Accent,
                    onTap = { vm.openBillLines() },
                )
            }
        }

        Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Text(
                "Tap what they are taking on the left. Saving keeps ONE bill open — come back and add to it as often as they ask.",
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("VAT 15%", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = TextSecondary)
                Spacer(Modifier.weight(1f))
                Text(formatMUR(t.vatCents), fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextSecondary)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("TOTAL", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = TextPrimary)
                Spacer(Modifier.weight(1f))
                Text(formatMUR(t.totalCents), fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 26.sp, color = Accent)
            }
            // The bill is its own document (see QuoteState.billDiscountReason) — a carwash
            // line added at the counter needs its own ceiling and its own reason, separate
            // from whatever the quote itself carried.
            val billAllowance = vm.billAllowance(s)
            val billBlockReason = vm.billDiscountBlockReason(s)
            if (billAllowance.actualCents > 0) {
                Text(
                    "Up to ${formatMUR(billAllowance.ceilingCents)} may be discounted on this bill.",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted,
                )
            }
            if (billAllowance.reasonRequired) {
                FilledInput(
                    value = s.billDiscountReason, onValueChange = vm::setBillDiscountReason,
                    placeholder = "Why — e.g. regular customer, repeat wash",
                    modifier = Modifier.fillMaxWidth(), height = 36.dp, radius = 9.dp, bg = InsetAlt, fontFamily = Barlow, fontSize = 12.5.sp,
                )
            }
            billBlockReason?.let {
                Text(it, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.sp, color = Danger)
                if (billAllowance.overCeiling) {
                    Text(
                        "Ask the owner →", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = Accent,
                        modifier = Modifier.clickable { vm.askOwnerForBill() },
                    )
                }
            }
            s.error?.let { Text(it, color = Danger, fontFamily = Barlow, fontSize = 12.sp) }
            // Saving is the default, and it does NOT issue — so it does not check the discount
            // block either (a draft may hold an over-limit discount so the cashier can go and
            // fetch approval). Issuing is the fiscal gate: that button alone checks it.
            val ready = !s.busy && s.billLines.isNotEmpty()
            val issueReady = ready && billBlockReason == null
            Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                OutlineBtn("Back", Modifier.weight(1f), 52) { if (!s.busy) vm.closeBill() }
                Box(
                    Modifier.weight(1.6f).height(52.dp)
                        .background(if (ready) Accent else InsetAlt, RoundedCornerShape(13.dp))
                        .clickable(enabled = ready) { vm.saveTheBill() },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        if (s.busy) "Saving…" else "Save bill",
                        fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                        color = if (ready) AccentInk else TextMuted,
                    )
                }
            }
            if (s.takesPayments) {
                Box(
                    Modifier.fillMaxWidth().height(46.dp)
                        .background(if (issueReady) AccentSoft else InsetAlt, RoundedCornerShape(13.dp))
                        .border(1.dp, if (issueReady) AccentLine else Color(0x17101A24), RoundedCornerShape(13.dp))
                        .clickable(enabled = issueReady) { vm.issueTheBill() },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        "They are paying now — issue & collect",
                        fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp,
                        color = if (issueReady) Accent else TextMuted,
                    )
                }
            }
        }
    }
}

/**
 * The quote's lines, on a surface of their own.
 *
 * They used to share the right column with the running totals, the flow strip and every
 * action beneath them — so the list got what was left, and opening a line for its discount,
 * its unit and its bullet points ran off the bottom. Same shape as the jobs board's work
 * order: a panel in from the right, over a scrim, with the screen behind it untouched.
 */
@Composable
private fun BoxScope.QuoteLinesSheet(s: QuoteState, vm: QuoteViewModel) {
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().background(Color(0x66101A24)).clickable(onClick = vm::closeLines))
        Column(
            Modifier.align(Alignment.CenterEnd).width(if (s.multiCar) 1180.dp else 720.dp).fillMaxHeight()
                .background(CardBg).border(1.dp, Hairline),
        ) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 15.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                Text(if (s.multiCar) "THE CARS" else "QUOTE LINES", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 20.sp, letterSpacing = 1.2.sp, color = TextPrimary)
                Text(
                    if (s.multiCar) "${s.cars.size} cars · ${s.lines.size} line${if (s.lines.size == 1) "" else "s"}"
                    else "${s.lines.size} line${if (s.lines.size == 1) "" else "s"}",
                    fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextMuted,
                )
                Spacer(Modifier.weight(1f))
                Text(
                    if (s.multiCar) "pick a car, then price it" else "tap a line to change it",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted,
                )
                Box(
                    Modifier.size(42.dp).border(1.dp, Color(0x2E101A24), RoundedCornerShape(12.dp))
                        .clickable(onClick = vm::closeLines),
                    contentAlignment = Alignment.Center,
                ) { Text("✕", fontFamily = Barlow, fontSize = 16.sp, color = TextSecondary) }
            }
            Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
            val tt = vm.totals(s)
            val sections = s.carSections
            // ONE CAR: the flat list, exactly as it always was.
            // SEVERAL: the cars stand down the left and the one you pick fills the right —
            // three cars is three prices to keep straight, and a single scrolling list makes
            // you hold which plate you are under in your head.
            Row(Modifier.weight(1f).fillMaxWidth()) {
                if (s.multiCar) {
                    Column(
                        Modifier.width(320.dp).fillMaxHeight().background(Inset)
                            .verticalScroll(rememberScrollState()).padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        sections.forEach { (car, rows) ->
                            CarTab(
                                car = car,
                                lineCount = rows.size,
                                subtotalCents = rows.sumOf { (i, _) -> tt.lineExclCents.getOrNull(i) ?: 0L },
                                open = (car?.id ?: NO_CAR) == s.selectedCarKey,
                                onClick = { vm.showQuoteCar(car?.id ?: NO_CAR) },
                            )
                        }
                    }
                    Box(Modifier.width(1.dp).fillMaxHeight().background(Hairline))
                }
                val shown = if (!s.multiCar) sections.firstOrNull()?.second.orEmpty()
                    else (sections.firstOrNull { (car, _) -> (car?.id ?: NO_CAR) == s.selectedCarKey } ?: sections.firstOrNull())?.second.orEmpty()
                Column(
                    Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState())
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    if (shown.isEmpty()) {
                        Column(Modifier.fillMaxWidth().padding(vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                if (s.multiCar) "Nothing on this car yet" else "No lines yet",
                                fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = TextMuted,
                            )
                            Text("Tap services and products on the left", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextMuted)
                        }
                    }
                    // Goods first, then the work, each under its own heading once a quote has
                    // both (owner, 2026-11-28: "which lines are tyres, which are services").
                    val (goods, work) = shown.partition { (i, _) -> !s.isServiceLine(i) }
                    val grouped = goods.isNotEmpty() && work.isNotEmpty()
                    listOf(s.goodsLabel(goods.map { it.first }) to goods, "Services" to work).forEach { (label, rows) ->
                        if (rows.isEmpty()) return@forEach
                        if (grouped) LinesGroupHeading(label, rows.size, rows.sumOf { (i, _) -> tt.lineExclCents.getOrNull(i) ?: 0L })
                        rows.forEach { (i, l) ->
                            // The ledger's ex-VAT line amount (owner decision, 2026-08-14): the price
                            // shows without VAT; the footer's VAT row carries the tax. The price box on
                            // the card keeps the typed shelf figure — that is entry, not presentation.
                            val lineTotal = tt.lineExclCents.getOrNull(i) ?: 0L
                            LineCard(l, i, lineTotal, editable = vm.editable(s), ops = quoteLineOps(vm))
                        }
                    }
                }
            }
            Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
            Box(Modifier.fillMaxWidth().padding(18.dp)) {
                Box(
                    Modifier.fillMaxWidth().height(52.dp).background(Accent, RoundedCornerShape(13.dp))
                        .clickable(onClick = vm::closeLines),
                    contentAlignment = Alignment.Center,
                ) { Text("Done", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = AccentInk) }
            }
        }
    }
}

/** "TYRES · 1 line … Rs 12,000.00" above a group of the lines sheet. */
@Composable
private fun LinesGroupHeading(label: String, count: Int, subtotalCents: Long) {
    Row(
        Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 2.dp, start = 2.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(label.uppercase(), fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, letterSpacing = 1.4.sp, color = TextPrimary)
        Text("$count line${if (count == 1) "" else "s"}", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextMuted)
        Box(Modifier.weight(1f).height(1.dp).background(Hairline))
        Text(formatMUR(subtotalCents), fontFamily = Mono, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextSecondary)
    }
}

/**
 * The bill's lines, on the same surface the quote's lines get.
 *
 * A line added at the counter is a full line — its price, its unit, its discount, what it
 * includes — and none of that fits in a basket that also has to show the running total and
 * the buttons. Quoted lines come across read-only: that is the price the customer agreed.
 */
@Composable
private fun BoxScope.BillLinesSheet(s: QuoteState, vm: QuoteViewModel) {
    val t = vm.billTotals(s)
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().background(Color(0x66101A24)).clickable(onClick = vm::closeBillLines))
        Column(
            Modifier.align(Alignment.CenterEnd).width(if (s.multiCar) 1180.dp else 720.dp).fillMaxHeight()
                .background(CardBg).border(1.dp, Hairline),
        ) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 15.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                Text("BILL LINES", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 20.sp, letterSpacing = 1.2.sp, color = TextPrimary)
                Text(
                    "${s.billLines.size} line${if (s.billLines.size == 1) "" else "s"}",
                    fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextMuted,
                )
                Spacer(Modifier.weight(1f))
                Text("tap a line to change it", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted)
                Box(
                    Modifier.size(42.dp).border(1.dp, Color(0x2E101A24), RoundedCornerShape(12.dp))
                        .clickable(onClick = vm::closeBillLines),
                    contentAlignment = Alignment.Center,
                ) { Text("✕", fontFamily = Barlow, fontSize = 16.sp, color = TextSecondary) }
            }
            Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                s.billLines.forEachIndexed { i, l ->
                    // The ledger's ex-VAT line amount (owner decision, 2026-08-14).
                    val lineTotal = t.lineExclCents.getOrNull(i) ?: 0L
                    val quoted = i < s.billQuotedCount
                    LineCard(
                        l, i, lineTotal, editable = true, ops = billLineOps(vm),
                        note = if (quoted) "from the quote" else "added now",
                        noteColor = if (quoted) TextMuted else Accent,
                    )
                }
            }
            Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
            Row(Modifier.fillMaxWidth().padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("TOTAL", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = TextPrimary)
                Spacer(Modifier.weight(1f))
                Text(formatMUR(t.totalCents), fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 24.sp, color = Accent)
                Spacer(Modifier.width(16.dp))
                Box(
                    Modifier.width(180.dp).height(52.dp).background(Accent, RoundedCornerShape(13.dp))
                        .clickable(onClick = vm::closeBillLines),
                    contentAlignment = Alignment.Center,
                ) { Text("Done", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = AccentInk) }
            }
        }
    }
}

/**
 * What is still owed on a quotation this one replaced.
 *
 * The whole harm of the case this exists for is silence: the bill hangs off the
 * SUPERSEDED quote, so it appeared on neither this screen nor the job, while the
 * journal counted it as revenue and the customer's statement showed it as owed.
 * So it says which bill, how much, and which of the two corrections applies.
 */
@Composable
private fun SupersededBillsCard(s: QuoteState) {
    Column(
        Modifier.fillMaxWidth().background(Inset, RoundedCornerShape(13.dp))
            .border(1.dp, Warning.copy(alpha = 0.45f), RoundedCornerShape(13.dp))
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            if (s.supersededBills.size == 1) "AN EARLIER BILL IS STILL STANDING" else "EARLIER BILLS ARE STILL STANDING",
            fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.5.sp, color = Warning,
        )
        Text(
            "Raised from a quotation this one replaced, and on no job — so it shows nowhere else, " +
                "while it is still counted as takings and still owed. Settle it before this work is billed.",
            fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, lineHeight = 16.sp, color = TextSecondary,
        )
        s.supersededBills.forEach { b ->
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        b.number ?: "Not numbered",
                        fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextPrimary,
                    )
                    Text(
                        // Money already taken cannot be voided away — only a credit note is honest.
                        (b.quoteNumber?.let { "from $it · " } ?: "") +
                            if (b.paid) "paid — raise a credit note" else "unpaid — void it",
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = Warning,
                    )
                }
                Text(
                    formatMUR(mu.carfection.pos.core.money.rupeesToCents(b.totalIncl)),
                    fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextPrimary,
                )
            }
        }
    }
}

/**
 * The bill (or bills) standing against this quote.
 *
 * The quotation is the price the customer signed for the WORK. A bottle of wax they pick up
 * on the way past the shelf goes on their bill instead — which is right, and which left the
 * quote screen showing exactly what it showed before, with no sign the extras had landed
 * anywhere at all. This is that sign, and tapping the open one goes back to it.
 */
@Composable
private fun BillsCard(s: QuoteState, vm: QuoteViewModel) {
    Column(
        Modifier.fillMaxWidth().background(Inset, RoundedCornerShape(13.dp))
            .border(1.dp, Hairline, RoundedCornerShape(13.dp)).padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            if (s.bills.size == 1) "THEIR BILL" else "THEIR BILLS",
            fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.5.sp, color = TextMuted,
        )
        s.bills.forEach { b ->
            Row(
                Modifier.fillMaxWidth()
                    .clickable(enabled = b.isDraft && !s.busy) { vm.convertToInvoice() },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        b.number ?: "Not issued yet",
                        fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                        color = if (b.isDraft) TextSecondary else TextPrimary,
                    )
                    Text(
                        // A draft is the one still being added to; anything else is a document.
                        if (b.isDraft) "open — tap to add more, collect it at Checkout" else b.status,
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp,
                        color = if (b.isDraft) Accent else TextMuted,
                    )
                }
                Text(formatMUR(b.totalCents), fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextPrimary)
            }
        }
    }
}

/**
 * Everything you can do to one line, handed in rather than reached for.
 *
 * The quotation and the bill hold two different lists of the same thing, so the card that
 * draws a line takes its verbs as an argument. Nothing else differs between them — a line
 * added at the counter deserves the price, the unit, the discount and the "what this
 * includes" that a quoted line gets.
 */
private class LineOps(
    val toggle: (Int) -> Unit,
    val setQty: (Int, Int) -> Unit,
    val setPrice: (Int, String) -> Unit,
    val setUnit: (Int, String) -> Unit,
    val setBullets: (Int, List<String>) -> Unit,
    val setDiscMode: (Int, DiscountMode) -> Unit,
    val setDiscPct: (Int, Int) -> Unit,
    val setDiscAmt: (Int, String) -> Unit,
    val remove: (Int) -> Unit,
)

private fun quoteLineOps(vm: QuoteViewModel) = LineOps(
    toggle = vm::toggleLine, setQty = vm::setQty, setPrice = vm::setPrice, setUnit = vm::setUnitLabel,
    setBullets = vm::setLineBullets, setDiscMode = vm::setLineDiscMode, setDiscPct = vm::setDiscount,
    setDiscAmt = vm::setLineDiscAmt, remove = vm::removeLine,
)

private fun billLineOps(vm: QuoteViewModel) = LineOps(
    toggle = vm::toggleBillLine, setQty = vm::setBillQty, setPrice = vm::setBillPrice, setUnit = vm::setBillUnitLabel,
    setBullets = vm::setBillLineBullets, setDiscMode = vm::setBillLineDiscMode, setDiscPct = vm::setBillDiscount,
    setDiscAmt = vm::setBillLineDiscAmt, remove = vm::removeBillLine,
)

/**
 * One line, collapsed to its title and its money, opened to be worked on.
 *
 * A line the counter may not touch — one that came across from a quote the customer has
 * already agreed — is passed `editable = false`, and then it simply does not open. [note]
 * is the one word that says which kind it is on the bill: "quoted", or "added now".
 */
@Composable
private fun LineCard(
    l: QuoteLine,
    i: Int,
    lineTotal: Long,
    editable: Boolean,
    ops: LineOps,
    note: String? = null,
    noteColor: Color = TextMuted,
    /** Where a tap goes. Defaults to opening this line's editor underneath it; the bill's
     *  compact basket sends it to the panel instead, which is where its editors live. */
    onTap: ((Int) -> Unit)? = null,
) {
    val discNote = when {
        l.discountMode == DiscountMode.PCT && l.discountPct > 0 -> "  ·  −${l.discountPct}%"
        l.discountMode == DiscountMode.AMT && l.discountAmtCents > 0 -> "  ·  −${formatMUR(l.discountAmtCents)}"
        else -> ""
    }
    Column(Modifier.fillMaxWidth().background(if (l.expanded) InsetAlt else Color(0xFFF1F4F7), RoundedCornerShape(12.dp)).border(1.dp, Color(0x12101A24), RoundedCornerShape(12.dp))) {
        Row(Modifier.fillMaxWidth().clickable(enabled = editable) { (onTap ?: ops.toggle)(i) }.padding(horizontal = 13.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(l.title, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.5.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("×${l.qty}${if (l.unitLabel.isNotBlank()) " ${l.unitLabel}" else ""}$discNote", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = TextMuted)
                    if (note != null) Text("·  $note", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = noteColor)
                }
                // Collapsed, the description is one muted line — enough to know it
                // is there. Expanded, it renders properly underneath.
                if (!l.expanded) {
                    val flat = richToPlainText(parseRichDoc(l.richJson)).ifBlank { l.description.orEmpty() }
                    if (flat.isNotBlank()) {
                        Text(
                            flat.replace("\n", " · "),
                            fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp,
                            color = TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            Text(formatMUR(lineTotal), fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextPrimary)
        }
        if (l.expanded) Column(Modifier.fillMaxWidth().padding(start = 13.dp, end = 13.dp, bottom = 11.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            // qty · unit price · remove
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StepBtn("−") { ops.setQty(i, l.qty - 1) }
                Text(l.qty.toString(), Modifier.width(30.dp), fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextPrimary, maxLines = 1)
                StepBtn("+") { ops.setQty(i, l.qty + 1) }
                Box(Modifier.width(1.dp).height(24.dp).background(Color(0x1F101A24)))
                Text("Rs", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = TextMuted)
                FilledInput(
                    value = l.priceText, onValueChange = { ops.setPrice(i, it) },
                    placeholder = "0.00", modifier = Modifier.weight(1f), height = 40.dp,
                    radius = 10.dp, bg = CardBg, fontFamily = Mono, fontSize = 13.5.sp,
                )
                FilledInput(
                    value = l.unitLabel, onValueChange = { ops.setUnit(i, it) },
                    placeholder = "unit", modifier = Modifier.width(88.dp), height = 40.dp,
                    radius = 10.dp, bg = CardBg, fontFamily = Barlow, fontSize = 13.sp,
                )
                Box(Modifier.size(40.dp).background(Color(0x1FD63A3A), RoundedCornerShape(10.dp)).clickable { ops.remove(i) }, contentAlignment = Alignment.Center) { Text("✕", color = Danger, fontFamily = Barlow, fontSize = 15.sp) }
            }
            LineDescription(l, i) { rows -> ops.setBullets(i, rows) }
            // discount: % presets or a typed Rs amount (VAT-inclusive, like the DB).
            // The owner's rule (2026-08-10): a service gives nothing away; a carwash goes to
            // 5% and only with a reason. See core/money/Allowance.kt.
            val discountDisabled = l.discountPolicy == "none"
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.alpha(if (discountDisabled) 0.5f else 1f)) {
                listOf(DiscountMode.PCT to "%", DiscountMode.AMT to "Rs").forEach { (m, lb) ->
                    val on = l.discountMode == m
                    Box(Modifier.height(34.dp).background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(9.dp)).border(1.dp, if (on) AccentLine else Color(0x17101A24), RoundedCornerShape(9.dp)).clickable(enabled = !discountDisabled) { ops.setDiscMode(i, m) }.padding(horizontal = 11.dp), contentAlignment = Alignment.Center) {
                        Text(lb, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = if (on) Accent else TextSecondary)
                    }
                }
                Box(Modifier.width(1.dp).height(24.dp).background(Color(0x1F101A24)))
                if (l.discountMode == DiscountMode.PCT) {
                    val presets = if (l.discountPolicy == "carwash") listOf(0, 5) else listOf(0, 5, 10, 15, 20)
                    presets.forEach { d ->
                        val on = l.discountPct == d
                        Box(Modifier.height(34.dp).background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(9.dp)).border(1.dp, if (on) AccentLine else Color(0x17101A24), RoundedCornerShape(9.dp)).clickable(enabled = !discountDisabled) { ops.setDiscPct(i, d) }.padding(horizontal = 10.dp), contentAlignment = Alignment.Center) {
                            Text(if (d == 0) "0%" else "$d%", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = if (on) Accent else TextSecondary)
                        }
                    }
                    Spacer(Modifier.weight(1f))
                } else {
                    FilledInput(
                        value = l.discountAmtText, onValueChange = { if (!discountDisabled) ops.setDiscAmt(i, it) },
                        placeholder = "Rs off (incl. VAT)", modifier = Modifier.weight(1f), height = 40.dp,
                        radius = 10.dp, bg = CardBg, fontFamily = Mono, fontSize = 13.5.sp,
                    )
                }
            }
            if (discountDisabled) {
                Text(
                    "This service is not discounted — ask the owner",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted,
                )
            } else if (l.discountPolicy == "carwash") {
                Text(
                    "Up to ${formatMUR(lineAllowanceCents(AllowanceLineInput(l.qty.toDouble(), l.unitCents, l.vatRate, l.discountPolicy), l.carwashPct))} may be discounted on this line.",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted,
                )
            }
        }
    }
}

// ── LIST ──────────────────────────────────────────────────────────────────────
@Composable
private fun ColumnScope.QuoteList(s: QuoteState, vm: QuoteViewModel, onGoIntake: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("QUOTATIONS", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 24.sp, letterSpacing = 1.5.sp, color = TextPrimary)
        Text("Tap a quote to edit — start new quotes from Intake", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextMuted)
        Spacer(Modifier.weight(1f))
        OutlineBtn("+ New intake", h = 44) { onGoIntake() }
    }
    val shown = vm.filteredQuotes(s)
    val retired = vm.retiredCount(s)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
        FilledInput(
            value = s.listQuery, onValueChange = vm::setListQuery,
            placeholder = "Search a quote — customer, plate or number…",
            modifier = Modifier.weight(1f), height = 44.dp, bg = CardBg, leadingSearch = true,
        )
        if (s.listQuery.isBlank() && retired > 0) {
            Text(
                // "Delivered" no longer covers it: billed and voided quotes retire here too.
                "$retired settled — search to find them",
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted,
            )
        }
        // Quotes no longer have to start at reception: plenty are raised over the phone, or
        // for a customer who is not leaving the car today.
        Box(
            Modifier.height(44.dp).background(Accent, RoundedCornerShape(12.dp))
                .clickable { vm.newQuote() }.padding(horizontal = 18.dp),
            contentAlignment = Alignment.Center,
        ) { Text("+ New quote", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = AccentInk) }
    }
    if (s.loading) {
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) { Text("Loading…", color = TextMuted) }
    } else if (s.error != null && s.quotes.isEmpty()) {
        // A failed load must never read as "no quotes" — that's how a broken list hides.
        Column(Modifier.weight(1f).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Spacer(Modifier.weight(1f))
            Text("Couldn’t load the quotes.", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Danger)
            Text(s.error, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextMuted)
            OutlineBtn("Try again", h = 44) { vm.loadQuotes() }
            Spacer(Modifier.weight(1f))
        }
    } else if (shown.isEmpty()) {
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
            Text(
                if (s.listQuery.isNotBlank()) "No quote matches “${s.listQuery}”."
                else if (s.quotes.isNotEmpty()) "Every quote is settled — search to find one."
                else "No quotes yet — start one from Intake, or tap New quote.",
                color = TextMuted, fontFamily = Barlow, fontSize = 14.sp,
            )
        }
    } else {
        LazyVerticalGrid(columns = GridCells.Fixed(3), horizontalArrangement = Arrangement.spacedBy(11.dp), verticalArrangement = Arrangement.spacedBy(11.dp), modifier = Modifier.weight(1f).fillMaxWidth()) {
            items(shown, key = { it.id }) { q ->
                Column(Modifier.card(15).clickable { vm.openQuote(q) }.padding(horizontal = 15.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(q.number ?: "Draft", fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, color = TextSecondary)
                        Spacer(Modifier.weight(1f))
                        StatusChip(q.status)
                        // A DRAFT bill is one still being added to at the counter — calling that
                        // "billed" on the list would retire a quote that has not been billed yet.
                        if (q.invoices.any { it.docType == "invoice" && it.status != "void" && it.status != "draft" }) StatusChip("billed")
                    }
                    Text(q.customers?.name ?: "—", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(listOfNotNull(q.vehicles?.plate, listOfNotNull(q.vehicles?.make, q.vehicles?.model).joinToString(" ").ifBlank { null }).joinToString(" · ").ifBlank { "—" }, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                        Text(formatMUR(mu.carfection.pos.core.money.rupeesToCents(q.totalIncl)), fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = TextPrimary)
                        Spacer(Modifier.weight(1f))
                        Text(q.updatedAt?.take(10) ?: "", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted)
                    }
                }
            }
        }
    }
}

// ── BUILDER ───────────────────────────────────────────────────────────────────
@Composable
private fun ColumnScope.QuoteBuilder(s: QuoteState, vm: QuoteViewModel, onViewJob: () -> Unit, onGoCheckout: () -> Unit) {
    // The client's signature strokes, in pad-local pixels. Hoisted to the builder because the
    // pad lives in the middle of the card and the "Create job" button is pinned to its foot —
    // they have to share it. Cleared whenever the accept panel opens or the quote changes, so
    // one client's signature can never be submitted for the next.
    val strokes = remember(s.quoteId, s.acceptOpen) { mutableStateListOf<List<Offset>>() }
    var padSize by remember { mutableStateOf(IntSize.Zero) }
    val strokePx = with(LocalDensity.current) { 4.dp.toPx() }
    val signed = strokes.any { it.size > 1 }
    // Accepting is two steps on the tablet: step 0 sets up the job (technician, booking,
    // estimate, deposit); step 1 is the signature alone, given the whole panel so a finger
    // has room. Reset whenever the panel opens or the quote changes.
    var acceptStep by remember(s.quoteId, s.acceptOpen) { mutableStateOf(0) }

    // header
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(44.dp).border(1.dp, Color(0x2E101A24), RoundedCornerShape(12.dp)).clickable { vm.back() }, contentAlignment = Alignment.Center) { Text("←", fontFamily = Barlow, fontSize = 18.sp, color = TextSecondary) }
        Text(s.ref.uppercase(), fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 24.sp, letterSpacing = 1.5.sp, color = TextPrimary)
        StatusChip(s.status)
        // Reachable for ANY quote with a customer on it — a draft included. A quotation
        // is sent so the customer can agree to it; sending issues the draft on the way
        // out, and an unsaved builder saves itself first. Re-sending an accepted quote
        // (lost WhatsApp, "email it too") goes through the same button.
        if (s.customerId != null && (s.quoteId != null || s.lines.isNotEmpty())) {
            Box(
                Modifier.height(34.dp).background(AccentSoft, RoundedCornerShape(10.dp))
                    .border(1.dp, AccentLine, RoundedCornerShape(10.dp))
                    .clickable { vm.openSend() }.padding(horizontal = 13.dp),
                contentAlignment = Alignment.Center,
            ) {
                // A quote two companies sell goes out as one quote each — say so on the button.
                val n = vm.companyParts(s).size.takeIf { it > 1 && (s.status == "draft" || s.amending) }
                    ?: s.checkoutGroupId?.let { g -> s.quotes.count { it.checkoutGroupId == g } }?.takeIf { it > 1 }
                Text(if (n != null) "Send $n quotes" else "Send", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Accent)
            }
        }
        // Revising is the only thing left to DO to a quote the customer has been shown, so it
        // belongs with the other header actions rather than buried under the lines.
        if (s.quoteId != null && !vm.editable(s) && s.status != "void") {
            // ...unless a bill on this quotation's line is still standing, in which case the
            // negotiation is over: revise_quote refuses it (the same rule the web has had
            // since it hid Revise on a billed quote), so offering the button could only
            // produce an error. "+ Add to bill", just below, is the door that still works —
            // what they picked up goes on the BILL, not on a re-signed quotation.
            //
            // BOTH halves are needed, and it is not obvious why. supersededBills covers a
            // bill raised from a quote this one REPLACED — the case no screen could see.
            // It deliberately does NOT include this quote's own bill (20260909000030: that
            // is the ordinary shape of a counter sale, not a warning), so on its own it
            // would let the button back onto every billed counter quote, where the RPC
            // still refuses. `billed` is that other half — the web's billedHref by another
            // name.
            if (canReviseQuote(s.billed, s.supersededBills.size)) Box(
                Modifier.height(34.dp).background(AccentSoft, RoundedCornerShape(10.dp))
                    .border(1.dp, AccentLine, RoundedCornerShape(10.dp))
                    .clickable(enabled = !s.busy) { vm.reviseQuote() }.padding(horizontal = 13.dp),
                contentAlignment = Alignment.Center,
            ) { Text(if (s.busy) "…" else "Revise", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Accent) }
            // The customer walks the shop while their car is in and asks for something else.
            // That goes on the BILL, not on the quotation: the quotation is the price they
            // signed, and reopening it for a bottle of wax would mean a revision and a fresh
            // signature for something nobody is negotiating. The bill is what they pay, and it
            // is still a draft until they do — so this just adds, with no ceremony at all.
            //
            // It stays here after the bill is issued, to say so. Not on a quote the customer
            // turned down or one that ran out, though: convert_quote_to_invoice refuses those
            // outright, so the button could only ever hand back an error. And not while a
            // bill from a quotation this one replaced is still standing, either — the same
            // condition that hides Revise (canReviseQuote): the RPC refuses the double-bill,
            // so the button could only error. The warning card below is the explanation.
            if (s.status != "declined" && s.status != "expired" && s.supersededBills.isEmpty()) Box(
                Modifier.height(34.dp).background(AccentSoft, RoundedCornerShape(10.dp))
                    .border(1.dp, AccentLine, RoundedCornerShape(10.dp))
                    .clickable(enabled = !s.busy) { vm.convertToInvoice() }.padding(horizontal = 13.dp),
                contentAlignment = Alignment.Center,
            ) { Text(if (s.busy) "…" else "+ Add to bill", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Accent) }
            // …and if they never come back. Lives up here with the other header
            // actions instead of buried at the bottom of the card, where it sat
            // below the fold and read as an afterthought. Same condition as the
            // Create-job card it belongs to: signed, no job yet, nothing billed.
            // Voided, not erased: the quote has a number and a signature, so what
            // was agreed stays on the record (the confirm dialog says so).
            if (s.status == "accepted" && s.jobId == null && !s.billed) Box(
                Modifier.height(34.dp).border(1.dp, Color(0x33D63B50), RoundedCornerShape(10.dp))
                    .clickable(enabled = !s.busy) { vm.askDelete() }.padding(horizontal = 13.dp),
                contentAlignment = Alignment.Center,
            ) { Text(if (s.busy) "…" else "No-show", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Danger) }
        }
        Spacer(Modifier.weight(1f))
        Text(s.who, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.5.sp, color = TextSecondary)
        s.vehPlate?.let { Box(Modifier.background(Plate, RoundedCornerShape(5.dp)).padding(horizontal = 9.dp, vertical = 4.dp)) { Text(it, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = Color(0xFF151208)) } }
        if (s.veh.isNotBlank()) Text(s.veh, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = TextMuted)
        // Only while it is a DRAFT. Once a quote is issued it is a document the customer has
        // been shown, so neither who it is for nor its existence is ours to change quietly.
        if (s.status == "draft") {
            Box(
                Modifier.height(38.dp).border(1.dp, Color(0x2E101A24), RoundedCornerShape(11.dp))
                    .clickable { vm.changeCustomer() }.padding(horizontal = 13.dp),
                contentAlignment = Alignment.Center,
            ) { Text("Change customer", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = TextSecondary) }
            Box(
                Modifier.height(38.dp).border(1.dp, Color(0x33D63B50), RoundedCornerShape(11.dp))
                    .clickable { vm.askDelete() }.padding(horizontal = 13.dp),
                contentAlignment = Alignment.Center,
            ) { Text("Discard", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = Danger) }
        }
    }

    s.intake?.workRequest?.let { IntakeRequestBanner(it) }

    Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        // LEFT 53 — category rail + search + product grid (the same catalogue Checkout browses,
        // so it gets the same rail: 795 products under 40-odd categories are not browsable as chips)
        // A quote the customer has already been shown — or signed — is not a shopping
        // screen. Showing 795 tappable products that silently do nothing is worse than
        // showing none, so the picker gives way to the one thing left to do: revise it.
        if (!vm.editable(s) && !s.billOpen) LockedQuotePanel(s, vm) else {
        CategoryRail(s, vm)
        Column(Modifier.weight(44f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            // The ad-hoc tile lives at the end of the grid — past hundreds of products, so it
            // may as well not exist. This button is the way in: a typed one-off line, always
            // one tap away.
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                FilledInput(
                    value = s.query, onValueChange = vm::setQuery,
                    placeholder = "Search products or scan a barcode…",
                    modifier = Modifier.weight(1f), height = 44.dp, bg = CardBg, leadingSearch = true,
                )
                Box(
                    Modifier.height(44.dp).background(AccentSoft, RoundedCornerShape(12.dp))
                        .border(1.5.dp, AccentLine, RoundedCornerShape(12.dp))
                        .clickable { vm.openAdhoc() }.padding(horizontal = 15.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("+ Ad-hoc line", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = Accent)
                }
            }
            LazyVerticalGrid(columns = GridCells.Fixed(2), horizontalArrangement = Arrangement.spacedBy(9.dp), verticalArrangement = Arrangement.spacedBy(9.dp), modifier = Modifier.fillMaxSize()) {
                items(vm.filteredProducts(s), key = { it.id }) { p ->
                    val count = s.lines.firstOrNull { it.productId == p.id }?.qty
                    Box(Modifier.height(96.dp).background(Tile, RoundedCornerShape(13.dp)).border(1.dp, Hairline, RoundedCornerShape(13.dp)).clickable { if (s.billOpen) vm.addToBill(p) else vm.addProduct(p) }.padding(horizontal = 13.dp, vertical = 10.dp)) {
                        // fillMaxHeight so the weight actually distributes — without it a 2-line
                        // name overflowed the tile and clipped the price off the bottom.
                        Column(Modifier.fillMaxHeight()) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Top) {
                                // Reference photo, in-flow like the counter's tile — costs space
                                // only on the products that actually have one.
                                p.photoUrl?.let { url ->
                                    coil.compose.AsyncImage(
                                        model = url, contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                                        modifier = Modifier.size(24.dp).clip(RoundedCornerShape(6.dp)),
                                    )
                                }
                                Column(Modifier.padding(end = 20.dp).weight(1f)) {
                                    Text(p.name, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.5.sp, lineHeight = 18.sp, color = TextPrimary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    val attr = p.attrLabel
                                    if (attr.isNotEmpty()) Text(attr, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.sp, color = TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            Spacer(Modifier.weight(1f))
                            Text(formatMUR(shelfCents(p.sellingPriceCents, p.vatRatePct, s.pricesInclVat, p.priceInclusive)), fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, color = TextSecondary)
                        }
                        if (count != null) Box(Modifier.align(Alignment.TopEnd).size(23.dp).background(Accent, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) { Text(count.toString(), fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.5.sp, color = AccentInk) }
                    }
                }
                item {
                    Column(Modifier.height(96.dp).fillMaxWidth().dashedBorder(Color(0x40101A24), 13.dp).clickable { vm.openAdhoc() }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                        Text("+", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 20.sp, color = TextSecondary)
                        Spacer(Modifier.height(6.dp))
                        Text("Ad-hoc line — typed", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, letterSpacing = 0.4.sp, color = TextSecondary)
                    }
                }
            }
        }
        }
        // RIGHT 47 — the bill while one is open, otherwise the quote's own lines
        if (s.billOpen) { BillPanel(s, vm); return@Row }
        Column(Modifier.weight(56f).fillMaxHeight().card()) {
            // Once the quote is locked its lines are read on the LEFT, in the wide half. This
            // column is then only the totals and what happens next — so it drops its header
            // and lets that block fill the card, rather than floating it under a title with
            // half a screen of nothing above it.
            val locked = !vm.editable(s)
            if (!locked) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("QUOTE LINES", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, letterSpacing = 1.6.sp, color = TextMuted)
                    Spacer(Modifier.weight(1f))
                    Text("${s.lines.size} line${if (s.lines.size == 1) "" else "s"}", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextSecondary)
                }
                Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
            }
            // Accepting takes over this middle region rather than growing the footer — that is
            // what used to push the buttons off the bottom of the screen. The signature pad then
            // sizes itself to whatever room is left, so it can never be clipped either.
            if (s.acceptOpen) {
                AcceptBody(s, vm, strokes, { padSize = it }, padSize, strokePx, acceptStep, Modifier.weight(1f))
            } else if (locked) {
                // Nothing here: the lines are on the left, and the totals block below fills
                // the card on its own.
            } else {
                // The lines moved to a panel of their own. This column is the summary — what the
                // quote comes to and what happens next — and it no longer has to share its height
                // with a list that grows, or with a line opened for its discount and its bullets.
                // WHICH CAR AM I PRICING? The catalogue is on the left of this same screen, so
                // the car has to be switchable from here — picking it inside the lines sheet and
                // closing it left you tapping products with no idea whose bonnet they landed on.
                if (s.multiCar) CarSwitcher(s, vm)
                Box(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp)
                        .height(56.dp).background(AccentSoft, RoundedCornerShape(13.dp))
                        .border(1.dp, AccentLine, RoundedCornerShape(13.dp))
                        .clickable { vm.openLines() },
                    contentAlignment = Alignment.Center,
                ) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            when {
                                s.multiCar -> "${s.cars.size} cars · ${s.lines.size} line${if (s.lines.size == 1) "" else "s"}"
                                s.lines.isEmpty() -> "No lines yet — tap to add"
                                else -> "Open the ${s.lines.size} line${if (s.lines.size == 1) "" else "s"}"
                            },
                            fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.5.sp, color = Accent,
                        )
                        Spacer(Modifier.weight(1f))
                        Text("→", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = Accent)
                    }
                }
            }
            // totals footer
            Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
            // Lines two companies sell go out as one quote each (tyre centre): a block per
            // company and the combined total replace the single quote's footer. The split may
            // grow into the card's free height (it scrolls inside once that runs out).
            val parts = vm.companyParts(s)
            val oneCombinedQuote = vm.singleCombinedQuote(s)
            val splitFills = parts.size > 1 && !s.acceptOpen
            Column(
                Modifier.fillMaxWidth().then(if (splitFills) Modifier.weight(1f, fill = false) else Modifier)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                // One of a visit's per-company quotes: the others, one tap away.
                VisitSiblings(s) { q -> vm.openQuote(q) }
                // Read below as well (the Sign/Accept button), so it lives outside the branch.
                val discountBlockReason = vm.discountBlockReason(s)
                if (parts.size > 1) CompanySplitTotals(s, parts, if (splitFills) Modifier.weight(1f, fill = false) else Modifier) else {
                val t = vm.totals(s)
                // Ex-VAT footer (owner decision, 2026-08-14): Subtotal and Line discounts are
                // taxable figures, VAT is its own row, and the TOTAL still lands on the typed
                // shelf prices. The full price is backed out on the LINE total (qty × unit), not
                // per unit then multiplied — extracting per unit and multiplying differs by a
                // cent from extracting once on the line, and that cent surfaced as a phantom
                // "Line discounts −Rs 0.01" row on an undiscounted qty ≥ 2 quote. Same rounding
                // as lineExclCents, so an undiscounted quote shows no discount row at all.
                val subtotalShown = s.lines.sumOf { l ->
                    val full = l.qty * l.unitCents
                    if (l.priceInclusive) netFromGrossCents(full, l.vatRate) else full
                }
                val lineDisc = subtotalShown - t.lineExclCents.sum()
                TotalLine("Subtotal", formatMUR(subtotalShown), TextSecondary)
                if (lineDisc > 0) TotalLine("Line discounts", "−" + formatMUR(lineDisc), Success)
                // basket (order-level) discount — % of the total, or Rs off (VAT-inclusive).
                // Once the quote has left draft this is only a figure to read: controls that
                // accept a tap and then quietly ignore it are worse than no controls at all.
                if (!vm.editable(s)) {
                    if (t.orderDiscountInclCents > 0) {
                        TotalLine("Basket discount", "−" + formatMUR(t.orderDiscountInclCents), Success)
                    }
                } else if (oneCombinedQuote) {
                    Text(
                        "One quote, numbered by the main company. Its later invoice still splits per company; quote-level discounts are off.",
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, lineHeight = 16.sp, color = TextMuted,
                    )
                } else Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Text("Basket discount", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = TextSecondary)
                    listOf(DiscountMode.PCT to "%", DiscountMode.AMT to "Rs").forEach { (m, lb) ->
                        val on = s.basketMode == m
                        Box(Modifier.height(30.dp).background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(8.dp)).border(1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(8.dp)).clickable { vm.setBasketMode(m) }.padding(horizontal = 9.dp), contentAlignment = Alignment.Center) {
                            Text(lb, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.5.sp, color = if (on) Accent else TextSecondary)
                        }
                    }
                    FilledInput(
                        value = s.basketText, onValueChange = vm::setBasketText,
                        placeholder = "0", modifier = Modifier.width(90.dp), height = 30.dp,
                        radius = 8.dp, bg = InsetAlt, fontFamily = Mono, fontSize = 12.5.sp,
                    )
                    Spacer(Modifier.weight(1f))
                    if (t.orderDiscountInclCents > 0) Text("−" + formatMUR(t.orderDiscountInclCents), fontFamily = Mono, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = Success)
                }
                // The database is the authority (app.assert_discount_allowed, raised from
                // inside issue_document) — this mirrors it so the builder can clamp an input
                // and explain the limit before the cashier fills a basket the server will not
                // be allowed to issue, and so an offline accept is never queued only to fail
                // the same guard on replay.
                val allowance = vm.allowance(s)
                if (vm.editable(s) && allowance.actualCents > 0) {
                    Text(
                        "Up to ${formatMUR(allowance.ceilingCents)} may be discounted on this bill.",
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted,
                    )
                }
                if (vm.editable(s) && allowance.reasonRequired) {
                    FilledInput(
                        value = s.discountReason, onValueChange = vm::setDiscountReason,
                        placeholder = "Why — e.g. regular customer, repeat wash",
                        modifier = Modifier.fillMaxWidth(), height = 36.dp, radius = 9.dp, bg = InsetAlt, fontFamily = Barlow, fontSize = 12.5.sp,
                    )
                }
                if (vm.editable(s) && discountBlockReason != null) {
                    Text(discountBlockReason, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.sp, color = Danger)
                    // The disabled Sign/Accept button below explains the ceiling; this is the
                    // way out of it — an owner's PIN, checked server-side, without signing the
                    // cashier out or anyone becoming an owner.
                    if (allowance.overCeiling) {
                        Text(
                            if (s.askOwnerBusy) "Saving…" else "Ask the owner →",
                            fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = Accent,
                            modifier = Modifier.clickable(enabled = !s.askOwnerBusy) { vm.askOwnerForQuote() },
                        )
                    }
                }
                if (vm.vatExemptOnly(s)) TotalLine("VAT", "VAT exempt", TextSecondary)
                else if (oneCombinedQuote) TotalLine("VAT", formatMUR(t.vatCents), TextSecondary)
                else TotalLine("VAT 15%", formatMUR(t.vatCents), TextSecondary)
                Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.Bottom) {
                    Text("TOTAL", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp, letterSpacing = 1.sp, color = TextPrimary)
                    Spacer(Modifier.weight(1f))
                    Text(formatMUR(t.totalCents), fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 26.sp, color = Accent)
                }
                }
                // The car's journey — same five steps as the back office. Hidden while the
                // client is signing: it is decorative at that moment, and the ~90dp it eats
                // is the difference between a cramped signature strip and a real pad.
                // Hidden while a line is OPEN for the same reason it is hidden while the client
                // signs: it is decorative at that moment, and the ~90dp it eats is the difference
                // between an editor you can read and one whose last row is clipped off.
                if (!s.acceptOpen && s.lines.none { it.expanded }) FlowStrip(
                    buildList {
                        // Goods over the counter never came in through intake and never go to a
                        // bay. Showing those two steps greyed out invites someone to go and
                        // "complete" them, on a sale that has no car in it — so a products-only
                        // quote is quote → signed → invoice, and nothing else.
                        val work = vm.hasService(s)
                        if (work) add(FlowStepUi("Intake", if (s.hasIntake) FlowState.DONE else FlowState.TODO, if (s.hasIntake) "recorded" else "walk-in"))
                        add(FlowStepUi("Quote", FlowState.DONE, s.ref))
                        add(FlowStepUi(
                            "Signed",
                            when {
                                s.status == "declined" -> FlowState.DECLINED
                                // A draft revision inherits job_id, not a signature. Reading the
                                // job as proof of signing made the strip claim "accepted" over a
                                // quote nobody had agreed to yet.
                                s.signed || s.status == "accepted" || (s.jobId != null && s.status != "draft") -> FlowState.DONE
                                else -> FlowState.TODO
                            },
                            if (s.signed) "client signed" else if (s.jobId != null) "accepted" else null,
                        ))
                        if (work) add(FlowStepUi("Job", if (s.jobId != null) FlowState.DONE else FlowState.TODO, s.jobId?.let { "on the board" }))
                        // A saved bill is not issued, so the step is not done — but it is not
                        // nothing either, and leaving the caption blank was the strip agreeing
                        // with the rest of the screen that the extras had gone nowhere.
                        add(FlowStepUi(
                            "Invoice",
                            if (s.createdInvoiceRef != null || s.billed) FlowState.DONE else FlowState.TODO,
                            s.createdInvoiceRef
                                ?: if (s.billed) "issued" else if (s.bills.any { it.isDraft }) "bill open" else null,
                        ))
                    }.withCurrent(),
                )
                s.error?.let { Text(it, color = Danger, fontSize = 12.sp) }
                // What they picked up while the car was in does NOT go on the quotation — so
                // the quote looked untouched, and the operator who had just added two bottles
                // had nowhere to see them. The bill says so, here, next to the totals.
                // Not while they are signing: that panel needs the height, and the bill is
                // not what is being agreed to.
                // A bill from a quotation this one replaced. It belongs to no job and shows
                // on no other screen — the counter charged INV-0204's two wipers a second
                // time with nothing anywhere saying the first bill existed.
                if (s.supersededBills.isNotEmpty() && !s.acceptOpen) SupersededBillsCard(s)
                if (s.bills.isNotEmpty() && !s.acceptOpen) BillsCard(s, vm)
                when {
                    // Already converted: a quote maps to exactly one job, so don't offer to make
                    // another — just open the one it produced.
                    // NOT while amending: revise reopens the SAME quote (same job link),
                    // so this branch would offer "View job" INSTEAD of Save and Accept —
                    // and a revised price could be typed and never saved. editable() is
                    // true while amending, which keeps this branch away until then.
                    s.jobId != null && !vm.editable(s) -> {
                        // The customer is standing there with their wallet out — take them to the
                        // money before anything else. The pad is already waiting on their bill.
                        if (s.depositPending) {
                            if (s.takesPayments) {
                                Box(Modifier.fillMaxWidth().height(52.dp).background(Accent, RoundedCornerShape(13.dp)).clickable { onGoCheckout() }, contentAlignment = Alignment.Center) {
                                    Text("Collect the deposit →", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = AccentInk)
                                }
                                Text(
                                    "The bill is waiting in Checkout with ${formatMUR(s.depositCents)} dialled in. Nothing has been taken yet.",
                                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, lineHeight = 15.sp, color = TextMuted,
                                )
                            } else {
                                // This tablet takes no money. The bill exists; say where it is paid.
                                Text(
                                    "Deposit invoice raised. Collect ${formatMUR(s.depositCents)} at the till — the bill is waiting in TO COLLECT. Nothing has been taken yet.",
                                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, lineHeight = 17.sp, color = TextSecondary,
                                )
                            }
                            JobCards(s, primary = false) { id -> vm.viewJob(id); onViewJob() }
                        } else {
                            JobCards(s, primary = true) { id -> vm.viewJob(id); onViewJob() }
                            Text(
                                if (s.jobs.size > 1)
                                    "This quote has been accepted — ${s.jobs.size} job cards are on the board, one for each car."
                                else "This quote has been accepted — JOB-${s.jobId.take(4).uppercase()} is on the board.",
                                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = TextMuted,
                            )
                        }
                    }
                    // Signed, but the work never started — the customer took the price away
                    // and has now come back. Raise the job from the quote they actually signed,
                    // rather than re-keying it as a new one.
                    // …but not one that has already been billed. Raising the bill now accepts
                    // the quote too (convert_quote_to_invoice, 20260804000010), so a walk-in
                    // sale lands here with no job — and "Create job →" / "Customer never came
                    // back" are both finished business for money already taken. Let it fall to
                    // the billed branch below, which says so.
                    // Goods waiting for pickup are not jobs either: the bill is a draft in TO
                    // COLLECT, and there is no car to put on the board. (Phone orders bill on
                    // collection; see shouldDeferGoodsBill.) The money is taken at the till,
                    // where the draft is issued as it lands.
                    s.status == "accepted" && s.jobId == null && !s.billed && !vm.hasService(s) && s.bills.any { it.isDraft } -> {
                        if (s.takesPayments) {
                            Box(
                                Modifier.fillMaxWidth().height(52.dp).background(Accent, RoundedCornerShape(13.dp))
                                    .clickable { onGoCheckout() },
                                contentAlignment = Alignment.Center,
                            ) { Text("Collect it in Checkout →", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = AccentInk) }
                        } else {
                            Box(Modifier.fillMaxWidth().height(52.dp).background(InsetAlt, RoundedCornerShape(13.dp)), contentAlignment = Alignment.Center) {
                                Text("Billed on collection — at the paying till", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextSecondary)
                            }
                        }
                        Text(
                            "The bill stays a draft until they pay — nothing is owed yet. It waits in TO COLLECT for pickup.",
                            fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, lineHeight = 16.sp, color = TextMuted,
                        )
                    }
                    s.status == "accepted" && s.jobId == null && !s.billed -> {
                        // The moment the crew CAN be kept — accepting for later had nowhere to
                        // put them, so this is where the promise made on the accept panel comes
                        // due. Same chips, so picking a crew works the same wherever you are.
                        CrewChips(s, vm)
                        // The date and deposit agreed at signing, back from the quote itself —
                        // accepting "for later" stores them there, so they survive closing the
                        // quote, the other tablet, and tomorrow. Editable here: what leaves on
                        // this tap is what is shown. Untouched, the job is unscheduled and no
                        // bill is raised — exactly as before.
                        MiniLabel("BOOKED IN FOR")
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                            val scheduled = s.startAt != null
                            PickerChip("📅  " + vm.startDateLabel(s), scheduled, Modifier.weight(1f)) { vm.openDatePicker() }
                            PickerChip("🕐  " + vm.startTimeLabel(s), scheduled, Modifier.weight(1f)) { vm.openTimePicker() }
                            Box(
                                Modifier.height(38.dp)
                                    .background(if (scheduled) InsetAlt else AccentSoft, RoundedCornerShape(19.dp))
                                    .border(if (scheduled) 1.dp else 1.5.dp, if (scheduled) Hairline else AccentLine, RoundedCornerShape(19.dp))
                                    .clickable { vm.startNow() }.padding(horizontal = 14.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text("Now", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (scheduled) TextSecondary else Accent)
                            }
                        }
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            MiniLabel("DEPOSIT ON COLLECTION")
                            Spacer(Modifier.weight(1f))
                            listOf(DiscountMode.PCT to "%", DiscountMode.AMT to "Rs").forEach { (m, lb) ->
                                val on = s.depositMode == m
                                Box(
                                    Modifier.height(28.dp).background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(8.dp))
                                        .border(1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(8.dp))
                                        .clickable { vm.setDepositMode(m) }.padding(horizontal = 11.dp),
                                    contentAlignment = Alignment.Center,
                                ) { Text(lb, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.5.sp, color = if (on) Accent else TextSecondary) }
                            }
                        }
                        if (s.depositMode == DiscountMode.PCT) {
                            Row(Modifier.fillMaxWidth().horizontalScrollRow(), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                                val chosen = vm.depositPct(s)
                                Box(
                                    Modifier.height(38.dp)
                                        .background(if (s.depositCents <= 0L) AccentSoft else Color(0xFFF6F8FA), RoundedCornerShape(19.dp))
                                        .border(if (s.depositCents <= 0L) 1.5.dp else 1.dp, if (s.depositCents <= 0L) AccentLine else Hairline, RoundedCornerShape(19.dp))
                                        .clickable { vm.pickDepositPct(null) }.padding(horizontal = 14.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text("None", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (s.depositCents <= 0L) Accent else TextSecondary)
                                }
                                QuoteViewModel.DEPOSIT_CHOICES.forEach { pct ->
                                    val on = chosen == pct
                                    Box(
                                        Modifier.height(38.dp)
                                            .background(if (on) AccentSoft else Color(0xFFF6F8FA), RoundedCornerShape(19.dp))
                                            .border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(19.dp))
                                            .clickable { vm.pickDepositPct(if (on) null else pct) }.padding(horizontal = 14.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text("$pct%", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (on) Accent else TextSecondary)
                                    }
                                }
                                if (s.depositCents > 0) {
                                    Spacer(Modifier.weight(1f))
                                    Text(formatMUR(s.depositCents), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Accent)
                                }
                            }
                        } else {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                                FilledInput(
                                    value = s.depositAmtText, onValueChange = vm::setDepositAmtText,
                                    placeholder = "Deposit amount (Rs)", modifier = Modifier.weight(1f), height = 40.dp,
                                    radius = 12.dp, bg = InsetAlt, fontFamily = Mono, fontSize = 14.sp,
                                )
                                if (s.depositCents > 0) Text(formatMUR(s.depositCents), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Accent)
                            }
                        }
                        if (s.depositCents > 0) {
                            Text(
                                "The bill is raised now so the deposit has something to pay into — collect it at the till, the balance stays on the invoice.",
                                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, lineHeight = 15.sp, color = TextMuted,
                            )
                        }
                        // Raising the job is minting too: convert_quote_to_job re-bills, and the
                        // RPC refuses over a standing superseded bill — so this button hides
                        // under the same condition as Revise, with the warning card above as
                        // the explanation.
                        if (s.supersededBills.isEmpty()) Box(
                            Modifier.fillMaxWidth().height(52.dp)
                                .background(if (s.busy) InsetAlt else Accent, RoundedCornerShape(13.dp))
                                .clickable(enabled = !s.busy) { vm.createJobFromQuote() },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                if (s.busy) "Creating…" else "Create job →",
                                fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                                color = if (s.busy) TextMuted else AccentInk,
                            )
                        }
                        Text(
                            "Signed and agreed. Put the car on the board whenever they bring it in.",
                            fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = TextMuted,
                        )
                    }
                    s.billed -> {
                        // There IS somewhere to go from here — the money. This was a grey box
                        // that named Checkout and could not take anybody to it, on a screen with
                        // nothing else left to press.
                        if (s.takesPayments) {
                            Box(
                                Modifier.fillMaxWidth().height(52.dp).background(Accent, RoundedCornerShape(13.dp))
                                    .clickable { onGoCheckout() },
                                contentAlignment = Alignment.Center,
                            ) { Text("Collect it in Checkout →", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = AccentInk) }
                        } else {
                            Box(Modifier.fillMaxWidth().height(52.dp).background(InsetAlt, RoundedCornerShape(13.dp)), contentAlignment = Alignment.Center) {
                                Text("Billed — collect it at the paying till", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextSecondary)
                            }
                        }
                        if (s.jobId != null) JobCards(s, primary = false) { id -> vm.viewJob(id); onViewJob() }
                        Text(
                            "This quote is billed, and an issued bill cannot be changed. Anything else they pick up is a counter sale in Checkout.",
                            fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, lineHeight = 16.sp, color = TextMuted,
                        )
                    }
                    !s.acceptOpen -> {
                        // Only a DRAFT can be saved. A quote the customer has already been shown
                        // cannot, and offering "Save draft" on one was a button that could only
                        // ever fail — what a sent quote needs is the way OUT, for the customer
                        // who says no. Voided, not erased: it has a number on it.
                        val work = vm.hasService(s)
                        Row(Modifier.padding(top = 7.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                            if (vm.editable(s)) {
                                OutlineBtn(if (s.busy) "Saving…" else if (s.savedRef != null) "Saved ✓" else "Save draft", Modifier.weight(1f), 52) { if (!s.busy) vm.saveDraft() }
                            } else {
                                Box(
                                    Modifier.weight(1f).height(52.dp).border(1.dp, Color(0x33D63B50), RoundedCornerShape(13.dp))
                                        .clickable(enabled = !s.busy) { vm.askDecline() },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(if (s.busy) "Working…" else "Customer declined", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = Danger)
                                }
                            }
                            // A price that was agreed once already is corrected with one
                            // button, not the whole ceremony: an old fork carries the
                            // agreement in revisionOf; an in-place amend carries it in
                            // its kept signature. Everything else still goes through
                            // the accept panel.
                            if (showQuoteUpdate(s.revisionOf, s.amending, s.signed, s.bills.isNotEmpty())) {
                                val ready = s.lines.isNotEmpty() && !s.busy && !s.updateChecking
                                Box(
                                    Modifier.weight(1.6f).height(52.dp)
                                        .background(if (ready) Accent else InsetAlt, RoundedCornerShape(13.dp))
                                        .clickable(enabled = ready) { vm.askUpdate() },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        if (s.busy) "Updating…" else if (s.updateChecking) "Checking…" else if (s.savedRef == QUOTE_UPDATED_MSG) QUOTE_UPDATED_MSG else "Update",
                                        fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                                        color = if (ready) AccentInk else TextMuted,
                                    )
                                }
                            } else Box(Modifier.weight(1.6f).height(52.dp).background(if (s.lines.isNotEmpty()) Accent else InsetAlt, RoundedCornerShape(13.dp)).clickable(enabled = s.lines.isNotEmpty()) { vm.openAccept() }, contentAlignment = Alignment.Center) {
                                // Nothing to put on the board when it is goods only — say so here
                                // rather than promising a job the accept panel will not create.
                                Text(if (!work) "Accept — goods only" else if (s.jobId != null) "Accept → update job" else "Accept → create job", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = if (s.lines.isNotEmpty()) AccentInk else TextMuted)
                            }
                        }
                        // Minting, like "+ Add to bill" above: hidden while a superseded bill
                        // stands, for the same reason — the RPC would only refuse it.
                        if (s.supersededBills.isEmpty()) Box(Modifier.fillMaxWidth().height(38.dp).clickable(enabled = s.lines.isNotEmpty() && !s.busy) { vm.convertToInvoice() }, contentAlignment = Alignment.Center) {
                            Text(if (s.busy) "Working…" else "Bill now — create invoice", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (s.lines.isNotEmpty()) Accent else TextMuted)
                        }
                    }
                    // Pinned to the foot of the card. Step 0 sets up the job and hands off to the
                    // signature; step 1 is the signing itself. Back on step 1 returns to setup,
                    // not out of the whole flow — the setup is easy to lose by accident otherwise.
                    else -> Row(Modifier.padding(top = 5.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                        if (acceptStep == 0) {
                            OutlineBtn("Back", Modifier.weight(1f), 52) { if (!s.busy) vm.closeAccept() }
                            Box(
                                Modifier.weight(1.6f).height(52.dp)
                                    .background(if (s.busy) InsetAlt else Accent, RoundedCornerShape(13.dp))
                                    .clickable(enabled = !s.busy) { acceptStep = 1 },
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    "Continue to signature →",
                                    fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                                    color = if (s.busy) TextMuted else AccentInk,
                                )
                            }
                        } else {
                            OutlineBtn("Back", Modifier.weight(1f), 52) { if (!s.busy) acceptStep = 0 }
                            val signReady = !s.busy && (signed || s.agreedVia != null) && discountBlockReason == null
                            Box(
                                Modifier.weight(1.6f).height(52.dp)
                                    .background(if (signReady) Accent else InsetAlt, RoundedCornerShape(13.dp))
                                    .clickable(enabled = signReady) {
                                        vm.create(
                                            if (s.agreedVia != null) null
                                            else strokesToPng(strokes.toList(), padSize.width, padSize.height, strokePx),
                                        )
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                // Goods only: no job exists or ever will — the signature IS the
                                // purchase, and the bill follows it straight to the pad. Saying
                                // "Create job" here was a promise the button never kept.
                                val goods = !vm.hasService(s)
                                val agreed = signed || s.agreedVia != null
                                Text(
                                    when {
                                        s.busy -> if (goods) "Billing…" else "Creating…"
                                        !agreed -> if (goods) "Sign to accept" else if (s.jobId != null) "Sign to update job" else "Sign to create job"
                                        goods -> if (s.takesPayments) "Accept — take payment" else "Accept — create invoice"
                                        !s.startJobNow -> "Accept — save for later"
                                        else -> "Create job"
                                    },
                                    fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                                    color = if (signReady) AccentInk else TextMuted,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun IntakeRequestBanner(request: mu.carfection.pos.core.data.IntakeWorkRequest) {
    Row(
        Modifier.fillMaxWidth().background(AccentSoft, RoundedCornerShape(12.dp))
            .border(1.dp, AccentLine, RoundedCornerShape(12.dp))
            .padding(horizontal = 13.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.background(Accent, RoundedCornerShape(7.dp)).padding(horizontal = 8.dp, vertical = 4.dp)) {
            Text("INTAKE", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 9.5.sp, letterSpacing = 0.8.sp, color = AccentInk)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                request.summary.ifBlank { "Reception request" },
                fontFamily = Barlow,
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            request.concern?.let {
                Text(it, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.5.sp, color = TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        request.priority?.let {
            Box(Modifier.background(CardBg, RoundedCornerShape(8.dp)).padding(horizontal = 8.dp, vertical = 4.dp)) {
                Text(it, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 9.5.sp, color = if (it == "Urgent") Danger else TextSecondary)
            }
        }
    }
}

/**
 * Everything the client has to see before they sign: who will do the work, when the car is
 * booked in, and the pad itself. It OWNS the middle of the card ([modifier] carries a
 * weight), so the pad grows into whatever room is left and the buttons below it stay put.
 */
@Composable
private fun AcceptBody(
    s: QuoteState,
    vm: QuoteViewModel,
    strokes: androidx.compose.runtime.snapshots.SnapshotStateList<List<Offset>>,
    onPadSize: (IntSize) -> Unit,
    padSize: IntSize,
    strokePx: Float,
    step: Int,
    modifier: Modifier = Modifier,
) {
    val signed = strokes.any { it.size > 1 }
    if (step == 1) { SignStep(s, vm, strokes, onPadSize, padSize, strokePx, signed, modifier); return }
    Column(modifier.fillMaxWidth()) {
        // Step 0 — set up the job. Scrolls, so adding rows (Takes about, Deposit) can never
        // crowd the panel; signing is a screen of its own now, reached with "Continue".
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
        // Everything from here to the deposit is about setting up a JOB — who does it, when the
        // car comes in, how long it takes. A goods-only quote never produces one, so on that
        // quote none of it is a question worth asking: there is no car to book in, nobody to
        // assign, and nothing to estimate. Signing is the whole ceremony.
        if (vm.hasService(s)) {

        // The first decision, because it governs everything under it: is the car here?
        // A quote signed today for work booked next month must not put a card on the board.
        Row(
            Modifier.fillMaxWidth().height(58.dp)
                .background(if (s.startJobNow) AccentSoft else Color(0xFFF6F8FA), RoundedCornerShape(14.dp))
                .border(if (s.startJobNow) 1.5.dp else 1.dp, if (s.startJobNow) AccentLine else Hairline, RoundedCornerShape(14.dp))
                .clickable { vm.setStartJobNow(!s.startJobNow) }
                .padding(horizontal = 15.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(13.dp),
        ) {
            Box(
                Modifier.size(26.dp)
                    .background(if (s.startJobNow) Accent else Color.Transparent, RoundedCornerShape(7.dp))
                    .border(2.dp, if (s.startJobNow) Accent else Hairline, RoundedCornerShape(7.dp)),
                contentAlignment = Alignment.Center,
            ) { if (s.startJobNow) Text("✓", color = AccentInk, fontSize = 15.sp, fontWeight = FontWeight.Bold) }
            Column(Modifier.weight(1f)) {
                Text("Start the work now", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextPrimary)
                Text(
                    if (s.startJobNow) "The car goes on the jobs board"
                    else "Signed only — open it and press Create job when they bring the car in",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = TextMuted,
                )
            }
        }

        // The picker only means something when a job is actually being raised — a quote
        // accepted "for later" has no job row for a crew to be saved onto yet (accept_quote
        // takes no technician), so offering the chips here would let the operator pick a crew
        // that silently vanishes. Ask again on "Create job", when it can actually be kept.
        if (s.startJobNow) {
            CrewChips(s, vm)
        } else {
            MiniLabel("TECHNICIAN")
            Text(
                "Picked when the car actually comes in — press \"Create job\" on this quote then.",
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextMuted,
            )
        }
        MiniLabel("BOOKED IN FOR")
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
            val scheduled = s.startAt != null
            PickerChip("📅  " + vm.startDateLabel(s), scheduled, Modifier.weight(1f)) { vm.openDatePicker() }
            PickerChip("🕐  " + vm.startTimeLabel(s), scheduled, Modifier.weight(1f)) { vm.openTimePicker() }
            Box(
                Modifier.height(38.dp)
                    .background(if (scheduled) InsetAlt else AccentSoft, RoundedCornerShape(19.dp))
                    .border(if (scheduled) 1.dp else 1.5.dp, if (scheduled) Hairline else AccentLine, RoundedCornerShape(19.dp))
                    .clickable { vm.startNow() }.padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text("Now", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (scheduled) TextSecondary else Accent)
            }
        }

        // Captured here because this is the moment the work is agreed — and it is the only
        // thing that can answer "when will my car be ready?". Optional: an unestimated job
        // simply shows no ETA rather than a made-up one.
        MiniLabel("TAKES ABOUT")
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            EstStepper("Days", vm.estimateDays(s), onMinus = { vm.bumpEstimateDays(s, -1) }, onPlus = { vm.bumpEstimateDays(s, +1) })
            EstStepper("Hours", vm.estimateHours(s), onMinus = { vm.bumpEstimateHours(s, -1) }, onPlus = { vm.bumpEstimateHours(s, +1) })
            Spacer(Modifier.weight(1f))
            if (s.estimateMinutes != null) {
                Text(QuoteViewModel.estimateLabel(s.estimateMinutes!!), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Accent)
                Text("Clear", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextSecondary, modifier = Modifier.clickable { vm.pickEstimate(null) }.padding(start = 8.dp))
            }
        }

        } // ← end of the job set-up, skipped entirely on a goods-only quote

        // Money on signing. Raising the bill is what gives the deposit something to land in —
        // which also fixes the price, so the panel says so rather than letting the shop find
        // out when a revision is refused.
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MiniLabel("DEPOSIT ON SIGNING")
            Spacer(Modifier.weight(1f))
            // % chips or a typed Rs amount — the shop asks for both.
            listOf(DiscountMode.PCT to "%", DiscountMode.AMT to "Rs").forEach { (m, lb) ->
                val on = s.depositMode == m
                Box(
                    Modifier.height(28.dp).background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(8.dp))
                        .border(1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(8.dp))
                        .clickable { vm.setDepositMode(m) }.padding(horizontal = 11.dp),
                    contentAlignment = Alignment.Center,
                ) { Text(lb, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.5.sp, color = if (on) Accent else TextSecondary) }
            }
        }
        if (s.depositMode == DiscountMode.PCT) {
            Row(Modifier.fillMaxWidth().horizontalScrollRow(), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                val chosen = vm.depositPct(s)
                Box(
                    Modifier.height(38.dp)
                        .background(if (s.depositCents <= 0L) AccentSoft else Color(0xFFF6F8FA), RoundedCornerShape(19.dp))
                        .border(if (s.depositCents <= 0L) 1.5.dp else 1.dp, if (s.depositCents <= 0L) AccentLine else Hairline, RoundedCornerShape(19.dp))
                        .clickable { vm.pickDepositPct(null) }.padding(horizontal = 14.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("None", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (s.depositCents <= 0L) Accent else TextSecondary)
                }
                QuoteViewModel.DEPOSIT_CHOICES.forEach { pct ->
                    val on = chosen == pct
                    Box(
                        Modifier.height(38.dp)
                            .background(if (on) AccentSoft else Color(0xFFF6F8FA), RoundedCornerShape(19.dp))
                            .border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(19.dp))
                            .clickable { vm.pickDepositPct(if (on) null else pct) }.padding(horizontal = 14.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("$pct%", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (on) Accent else TextSecondary)
                    }
                }
                if (s.depositCents > 0) {
                    Spacer(Modifier.weight(1f))
                    Text(formatMUR(s.depositCents), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Accent)
                }
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                FilledInput(
                    value = s.depositAmtText, onValueChange = vm::setDepositAmtText,
                    placeholder = "Deposit amount (Rs)", modifier = Modifier.weight(1f), height = 40.dp,
                    radius = 12.dp, bg = InsetAlt, fontFamily = Mono, fontSize = 14.sp,
                )
                if (s.depositCents > 0) Text(formatMUR(s.depositCents), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Accent)
            }
        }
        if (s.depositCents > 0) {
            Text(
                "The bill is raised now so the deposit has something to pay into — which fixes this price. " +
                    "Changing it later needs a credit note, not a revision.",
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, lineHeight = 15.sp, color = TextMuted,
            )
        }
        } // ── end of the setup column ──
    }
}

/**
 * Step 1 of accepting — the signature, on a screen of its own. With nothing competing for the
 * panel the pad fills it, so there is real room to sign with a finger. A short recap sits above
 * so the client sees exactly what they're agreeing to before they put pen to glass.
 */
@Composable
private fun SignStep(
    s: QuoteState,
    vm: QuoteViewModel,
    strokes: androidx.compose.runtime.snapshots.SnapshotStateList<List<Offset>>,
    onPadSize: (IntSize) -> Unit,
    /** The pad's own pixel size — the strip previews the strokes scaled out of it. */
    padSize: IntSize,
    strokePx: Float,
    signed: Boolean,
    modifier: Modifier = Modifier,
) {
    // Everyone on the job, lead first — the customer is signing off on who is doing the work,
    // so naming only the lead would understate it.
    val crewNames = s.crew.mapNotNull { id ->
        s.technicians.firstOrNull { it.id == id }?.displayName?.replace(Regex("\\s*\\(.*\\)$"), "")
    }
    Column(
        modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // A one-glance recap of the setup they're signing off on. Goods only: there is no
        // technician, no booking and no estimate — reciting "Assign later · Today · Now"
        // over a counter sale reads like the app is planning work nobody asked for. What
        // matters there is what signing does: the bill is raised on the spot.
        Column(
            Modifier.fillMaxWidth().background(InsetAlt, RoundedCornerShape(12.dp)).padding(horizontal = 13.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            if (vm.hasService(s)) {
                RecapRow(
                    if (crewNames.size > 1) "Crew" else "Technician",
                    crewNames.joinToString(", ").ifEmpty { "Assign later" },
                )
                RecapRow("Booked in", vm.startDateLabel(s) + " · " + vm.startTimeLabel(s))
                if (s.estimateMinutes != null) RecapRow("Ready in about", QuoteViewModel.estimateLabel(s.estimateMinutes!!))
            } else {
                RecapRow("Goods only", if (s.takesPayments) "signing raises the bill — payment is next" else "signing raises the bill for the paying till")
            }
            if (s.depositCents > 0) RecapRow("Deposit on signing", formatMUR(s.depositCents))
        }

        // A quotation sent by WhatsApp is answered by WhatsApp. Demanding a signature from a
        // customer who is not in the room meant a quote could be sent and then never accepted
        // at all — so the pad is one way to evidence agreement, not the only one.
        // padOpen lives here (not next to the button below) so the small "Sign again"
        // link beside Clear opens the same pad — whichever tab journey got here.
        var padOpen by remember { mutableStateOf(false) }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            MiniLabel(if (s.agreedVia == null) "CLIENT SIGNATURE" else "HOW THEY AGREED")
            Spacer(Modifier.weight(1f))
            if (signed && s.agreedVia == null) {
                Text("Sign again", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = Accent, modifier = Modifier.clickable { padOpen = true }.padding(horizontal = 4.dp))
                Text("Clear", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = Accent, modifier = Modifier.clickable { strokes.clear() }.padding(horizontal = 4.dp))
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            listOf(null to "Signing here", "whatsapp" to "WhatsApp", "phone" to "Phone", "email" to "Email")
                .filter { (via, _) -> s.whatsapp || via != "whatsapp" }
                .forEach { (via, label) ->
                val on = s.agreedVia == via
                Box(
                    Modifier.weight(1f).height(36.dp)
                        .background(if (on) AccentSoft else Inset, RoundedCornerShape(10.dp))
                        .border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(10.dp))
                        .clickable { strokes.clear(); vm.setAgreedVia(via) },
                    contentAlignment = Alignment.Center,
                ) { Text(label, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = if (on) Accent else TextSecondary) }
            }
        }
        if (s.agreedVia != null) {
            // No weight: weight measures to whatever is left, and what was left is how the
            // signature pad next door came to be squeezed out of existence. This block sizes
            // to its own text and the column absorbs the slack below it.
            Column(
                Modifier.fillMaxWidth().heightIn(min = 120.dp)
                    .background(Inset, RoundedCornerShape(12.dp)).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    s.who.ifBlank { "The customer" } + " agreed by " +
                        when (s.agreedVia) { "whatsapp" -> "WhatsApp"; "phone" -> "phone"; else -> "email" },
                    fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 21.sp, color = TextPrimary,
                )
                Text(
                    "Recorded against " + s.ref + " with the time, in place of a signature. " +
                        "Tap Signing here instead if they are in front of you.",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, lineHeight = 19.sp, color = TextMuted,
                )
            }
            Spacer(Modifier.weight(1f))
        } else {
            // THE WAY IN IS A BUTTON, AND ITS HEIGHT IS NOT NEGOTIABLE.
            //
            // This was a 96.dp preview box you tapped. On a quote with a few lines it
            // vanished: this column also carries the recap, the channel chips, the
            // totals, the discount ceiling, the reason field and the actions, and when
            // the parent hands it less height than all that needs, the box at the bottom
            // is what gets crushed. The customer was then looking at a signature section
            // with no way to sign — reported from the shop floor on 2026-08-11, and the
            // second time this pad has been squeezed out of existence (see the comment
            // in the agreedVia branch above).
            //
            // A fixed 52.dp button with requiredHeight cannot be compressed by a parent
            // that is short of room — unlike height(), which is only a preference. The
            // preview of what they drew is nice to have, so IT takes the squeeze now
            // instead: it sits above the button and may shrink to nothing without ever
            // costing anyone the ability to sign.
            //
            // Once signed, the big button goes away entirely: the preview above stays
            // tappable and a small "Sign again" sits beside Clear in the header. The
            // old full-width button could not shrink, so in a crushed column it
            // overflowed and drew OVER the signature it was meant to redo.
            if (signed) {
                Box(
                    Modifier.fillMaxWidth().heightIn(min = 0.dp, max = 84.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color.White)
                        .border(1.dp, Hairline, RoundedCornerShape(12.dp))
                        .clickable { padOpen = true },
                    contentAlignment = Alignment.Center,
                ) {
                    // What they actually drew, scaled down to fit — proof it was captured,
                    // not a tick that could lie about an empty pad.
                    Canvas(Modifier.fillMaxSize().padding(8.dp)) {
                        if (padSize.width > 0 && padSize.height > 0) {
                            val k = minOf(size.width / padSize.width, size.height / padSize.height)
                            val dx = (size.width - padSize.width * k) / 2f
                            val dy = (size.height - padSize.height * k) / 2f
                            strokes.forEach { pts ->
                                if (pts.size > 1) {
                                    val path = androidx.compose.ui.graphics.Path().apply {
                                        moveTo(pts[0].x * k + dx, pts[0].y * k + dy)
                                        for (i in 1 until pts.size) lineTo(pts[i].x * k + dx, pts[i].y * k + dy)
                                    }
                                    drawPath(path, Color(0xFF101A24), style = Stroke(width = strokePx * k, cap = StrokeCap.Round, join = StrokeJoin.Round))
                                }
                            }
                        }
                    }
                    Text(
                        "tap to sign again",
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.5.sp, color = TextMuted,
                        modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp),
                    )
                }
            }

            // requiredHeight, not height: a parent short of room can shrink the latter.
            // This is the control that lets a customer accept the quotation at all, so it
            // does not shrink, and it does not scroll away. Only needed until signed —
            // after that the preview and the header link are the way back in.
            if (!signed) Box(
                Modifier.fillMaxWidth().requiredHeight(52.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(AccentSoft)
                    .border(1.5.dp, AccentLine, RoundedCornerShape(12.dp))
                    .clickable { padOpen = true },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    "Sign here",
                    fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                    color = Accent,
                )
            }
            if (!signed) {
                Text(
                    "Hand them the tablet — they sign to accept this quotation",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted,
                )
            }
            Spacer(Modifier.weight(1f))
            if (padOpen) SignaturePadDialog(s, strokes, onPadSize, strokePx, signed) { padOpen = false }
        }
    }
}

/**
 * The pad, on top of everything, at a size a person can sign at.
 *
 * Points are clamped to the pad's bounds and the canvas clips, so a signature that runs past
 * the edge stops at the edge instead of being drawn across the card — the PNG that gets stored
 * is exactly what the client saw. [onPadSize] reports THIS pad's pixels, which is what
 * strokesToPng renders at.
 */
@Composable
private fun SignaturePadDialog(
    s: QuoteState,
    strokes: androidx.compose.runtime.snapshots.SnapshotStateList<List<Offset>>,
    onPadSize: (IntSize) -> Unit,
    strokePx: Float,
    signed: Boolean,
    onClose: () -> Unit,
) {
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(Modifier.width(940.dp).card().padding(22.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    MiniLabel("CLIENT SIGNATURE")
                    Text(
                        "${s.who.ifBlank { "The customer" }} signs to accept ${s.ref}",
                        fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 21.sp, color = TextPrimary,
                    )
                }
                if (signed) {
                    Box(
                        Modifier.height(40.dp).border(1.dp, Hairline, RoundedCornerShape(11.dp))
                            .clickable { strokes.clear() }.padding(horizontal = 16.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("Clear", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = Accent) }
                }
            }
            Box(
                Modifier.fillMaxWidth().height(420.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White)
                    .border(1.dp, Hairline, RoundedCornerShape(12.dp))
                    .onSizeChanged(onPadSize)
                    .pointerInput(Unit) {
                        fun clamp(p: Offset) = Offset(
                            p.x.coerceIn(0f, size.width.toFloat()),
                            p.y.coerceIn(0f, size.height.toFloat()),
                        )
                        detectDragGestures(
                            onDragStart = { pos -> strokes.add(listOf(clamp(pos))) },
                            onDrag = { change, _ ->
                                change.consume()
                                if (strokes.isNotEmpty()) strokes[strokes.lastIndex] = strokes.last() + clamp(change.position)
                            },
                        )
                    },
            ) {
                if (!signed) Text(
                    "Sign here",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 14.sp, color = TextMuted,
                    modifier = Modifier.align(Alignment.Center),
                )
                Canvas(Modifier.fillMaxSize()) {
                    strokes.forEach { pts ->
                        if (pts.size > 1) {
                            val path = androidx.compose.ui.graphics.Path().apply {
                                moveTo(pts[0].x, pts[0].y)
                                for (i in 1 until pts.size) lineTo(pts[i].x, pts[i].y)
                            }
                            drawPath(path, Color(0xFF101A24), style = Stroke(width = strokePx, cap = StrokeCap.Round, join = StrokeJoin.Round))
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                // Close, don't erase. Reopening the pad to look at a signature already given
                // and losing it to the Cancel button would be a nasty way to learn the rule —
                // Clear is the button that throws work away, and it says so.
                OutlineBtn("Close", Modifier.weight(1f), 52, onClose)
                Box(
                    Modifier.weight(1.6f).height(52.dp)
                        .background(if (signed) Accent else InsetAlt, RoundedCornerShape(13.dp))
                        .clickable(enabled = signed, onClick = onClose),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        if (signed) "Done" else "Waiting for their signature",
                        fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp,
                        color = if (signed) AccentInk else TextMuted,
                    )
                }
            }
        }
    }
}

@Composable private fun RecapRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextMuted)
        Spacer(Modifier.weight(1f))
        Text(value, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Days / hours estimate stepper: [−] value [+] with a caption. Reuses the shared StepBtn. */
@Composable
private fun EstStepper(caption: String, value: Int, onMinus: () -> Unit, onPlus: () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(caption, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 9.5.sp, letterSpacing = 0.8.sp, color = TextMuted)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            StepBtn("−") { onMinus() }
            Box(Modifier.width(46.dp).height(40.dp), contentAlignment = Alignment.Center) {
                Text(value.toString(), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = TextPrimary)
            }
            StepBtn("+") { onPlus() }
        }
    }
}

/**
 * What stands where the product picker was, once a quote has left draft.
 *
 * A quote the customer has been shown is not a shopping screen — 795 tappable products
 * that silently do nothing are worse than none. But it IS the thing everyone wants to
 * read, and squeezing four lines into the narrow right-hand column beside the totals,
 * the flow strip and the crew picker showed one of them. So the lines move here, into
 * the wide half, and the right-hand column becomes the "what happens next" column.
 *
 * Revising lives in the header now, with Send — the two things left to do to this quote.
 */
@Composable
private fun RowScope.LockedQuotePanel(s: QuoteState, vm: QuoteViewModel) {
    val accepted = s.status == "accepted" || s.signed
    val totals = vm.totals(s)
    Column(Modifier.weight(53f).fillMaxHeight().card()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("QUOTE LINES", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, letterSpacing = 1.6.sp, color = TextMuted)
            Spacer(Modifier.weight(1f))
            Text(
                "${s.lines.size} line${if (s.lines.size == 1) "" else "s"}",
                fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextSecondary,
            )
        }
        Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))

        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (!s.linesLoaded) {
                Text("Loading the items…", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = TextMuted)
            }
            s.carSections.forEach { (car, rows) ->
              if (s.multiCar) {
                  CarHeading(
                      car = car,
                      subtotalCents = rows.sumOf { (i, _) -> totals.lineExclCents.getOrNull(i) ?: 0L },
                      open = false, onClick = null,
                  )
              }
              rows.forEach { (i, l) ->
                // The ledger's ex-VAT line amount (owner decision, 2026-08-14).
                val lineTotal = totals.lineExclCents.getOrNull(i) ?: 0L
                val discNote = when {
                    l.discountMode == DiscountMode.PCT && l.discountPct > 0 -> "  ·  −${l.discountPct}%"
                    l.discountMode == DiscountMode.AMT && l.discountAmtCents > 0 -> "  ·  −${formatMUR(l.discountAmtCents)}"
                    else -> ""
                }
                // Read-only by design: no tap target, because there is nothing to open. The
                // prices are the ones the customer agreed to.
                Row(
                    Modifier.fillMaxWidth().background(Color(0xFFF1F4F7), RoundedCornerShape(12.dp))
                        .border(1.dp, Color(0x12101A24), RoundedCornerShape(12.dp))
                        .padding(horizontal = 14.dp, vertical = 13.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(l.title, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = TextPrimary)
                        Text("×${l.qty}$discNote", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted)
                    }
                    Text(formatMUR(lineTotal), fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = TextPrimary)
                }
              }
            }
            // What they picked up while the car was in. NOT on the quotation — the quote is the
            // price they signed — but this is where the counter looks for them, so this is where
            // they are listed, under their own heading and on their own bill.
            val extras = s.bills.flatMap { it.extras }
            if (extras.isNotEmpty()) BillExtrasSection(s, vm, extras)
        }

        Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
        // Says what the header actually offers. Once a bill on this quotation's line is
        // standing, Revise is gone (canReviseQuote) and telling the operator to use it
        // sends them hunting for a button that is not there — and, if they find it on
        // another screen, into a refusal from revise_quote. The bill is the door then.
        val canRevise = canReviseQuote(s.billed, s.supersededBills.size)
        val howToChange =
            if (canRevise) " Revise to change them: this same quote reopens for editing on its number."
            else " These prices are billed now — anything else they take goes on that bill."
        Text(
            if (accepted)
                "Signed — the customer agreed to these prices, so they stay exactly as agreed.$howToChange"
            else
                "Sent — the customer has been shown these prices.$howToChange",
            Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, lineHeight = 18.sp, color = TextMuted,
        )
    }
}

/**
 * The car the next product will be added to, switchable without leaving the catalogue.
 *
 * One chip per car (plus the not-for-a-car bucket once something is in it), the open one
 * marked, and a plain line underneath saying where the next tap lands — because on a quote
 * covering three cars, "which car is this for" is the question being answered on every
 * single tap, and the answer must never be somewhere else on the screen.
 */
@Composable
private fun CarSwitcher(s: QuoteState, vm: QuoteViewModel) {
    val tt = vm.totals(s)
    val sections = s.carSections
    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            sections.forEach { (car, rows) ->
                // The loose bucket earns a chip only once something is actually in it: an empty
                // "Not for a car" tab beside two plates is a question nobody asked.
                if (car == null && rows.isEmpty()) return@forEach
                val key = car?.id ?: NO_CAR
                val open = key == s.selectedCarKey
                Column(
                    Modifier.background(if (open) Accent else InsetAlt, RoundedCornerShape(11.dp))
                        .border(if (open) 0.dp else 1.dp, if (open) Color.Transparent else Hairline, RoundedCornerShape(11.dp))
                        .clickable(enabled = vm.editable(s)) { vm.showQuoteCar(key) }
                        .padding(horizontal = 11.dp, vertical = 7.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Text(
                        car?.plate ?: car?.label ?: "Other",
                        fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 12.5.sp,
                        color = if (open) AccentInk else TextSecondary, maxLines = 1,
                    )
                    Text(
                        formatMUR(rows.sumOf { (i, _) -> tt.lineExclCents.getOrNull(i) ?: 0L }),
                        fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 11.sp,
                        color = if (open) AccentInk.copy(alpha = 0.75f) else TextMuted,
                    )
                }
            }
        }
        val openCar = s.cars.firstOrNull { it.id == s.selectedCarKey }
        Text(
            "Adding to " + (openCar?.plate ?: openCar?.label ?: "no car — counter items"),
            fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.5.sp, color = TextMuted,
        )
    }
}

/**
 * One car in the list down the left of the lines screen: its plate, what it is, how much is
 * on it so far. Tapping it shows that car's charges — and makes it the car the next product
 * tapped in the catalogue lands on, which is why the open one is unmistakable.
 */
@Composable
private fun CarTab(car: QuoteCar?, lineCount: Int, subtotalCents: Long, open: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.fillMaxWidth()
            .background(if (open) CardBg else Color(0x0A101A24), RoundedCornerShape(12.dp))
            .border(if (open) 2.dp else 1.dp, if (open) Accent else Hairline, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 11.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (car?.plate != null) {
            Box(Modifier.background(mu.carfection.pos.ui.theme.Plate, RoundedCornerShape(5.dp)).padding(horizontal = 9.dp, vertical = 4.dp)) {
                Text(car.plate, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, letterSpacing = 0.5.sp, color = Color(0xFF151208))
            }
        }
        Text(
            car?.label?.ifBlank { "Vehicle" } ?: "Not for a car",
            fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp,
            color = if (open) TextPrimary else TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (lineCount == 0) "nothing yet" else "$lineCount line${if (lineCount == 1) "" else "s"}",
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted,
            )
            Spacer(Modifier.weight(1f))
            Text(formatMUR(subtotalCents), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = if (open) Accent else TextSecondary)
        }
    }
}

/**
 * The plate a group of charges sits under, with that car's own subtotal.
 *
 * Only drawn when the quotation covers more than one car. The subtotal is ex-VAT, like
 * every other figure on a customer document (2026-08-14) — the till slip prints the same
 * grouping gross, because that is the basis a slip has always used.
 */

/**
 * "View job" — one card, or one row per car when the visit brought several.
 *
 * A quotation covering three cars produces THREE job cards, and a single button could only
 * ever open one of them: it went through documents.job_id, which names the first car and
 * knows nothing of the other two. Yogen's Vitz opened every time, and the Eclipse and the
 * GT86 were reachable only by hunting the board.
 *
 * Each row names the car, so the cashier picks the card they mean. One car keeps the plain
 * button it always had — [primary] is the full-width accented one offered when there is
 * nothing else competing for the tap.
 */
@Composable
private fun JobCards(s: QuoteState, primary: Boolean, onOpen: (String?) -> Unit) {
    when {
        s.jobs.size > 1 -> s.jobs.forEach { j ->
            Row(
                Modifier.fillMaxWidth().height(46.dp)
                    .border(1.dp, AccentLine, RoundedCornerShape(13.dp))
                    .clickable { onOpen(j.id) }
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                j.plate?.let { plate ->
                    Box(Modifier.background(mu.carfection.pos.ui.theme.Plate, RoundedCornerShape(5.dp)).padding(horizontal = 8.dp, vertical = 3.dp)) {
                        Text(plate, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, letterSpacing = 0.5.sp, color = Color(0xFF151208))
                    }
                }
                Text(
                    j.label, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                    color = TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
                Text(j.code, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = Accent)
            }
        }
        primary -> Box(
            Modifier.fillMaxWidth().height(52.dp).background(Accent, RoundedCornerShape(13.dp)).clickable { onOpen(null) },
            contentAlignment = Alignment.Center,
        ) { Text("View job →", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = AccentInk) }
        else -> Box(
            Modifier.fillMaxWidth().height(46.dp).border(1.dp, AccentLine, RoundedCornerShape(13.dp)).clickable { onOpen(null) },
            contentAlignment = Alignment.Center,
        ) { Text("View job", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Accent) }
    }
}

@Composable
private fun CarHeading(car: QuoteCar?, subtotalCents: Long, open: Boolean, onClick: (() -> Unit)?) {
    Row(
        Modifier.fillMaxWidth()
            .background(if (open) AccentSoft else InsetAlt, RoundedCornerShape(10.dp))
            .border(if (open) 1.5.dp else 1.dp, if (open) AccentLine else Hairline, RoundedCornerShape(10.dp))
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        if (car?.plate != null) {
            Box(Modifier.background(mu.carfection.pos.ui.theme.Plate, RoundedCornerShape(5.dp)).padding(horizontal = 8.dp, vertical = 3.dp)) {
                Text(car.plate, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = Color(0xFF151208))
            }
        }
        Text(
            car?.label?.ifBlank { "Vehicle" } ?: "Not for a car",
            Modifier.weight(1f), fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp,
            color = if (open) Accent else TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
        Text(formatMUR(subtotalCents), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 13.5.sp, color = if (open) Accent else TextSecondary)
    }
}

/**
 * The things they picked up at the counter, listed under the quote's own lines.
 *
 * They are on the BILL, not the quotation — reopening a signed quote for a bottle of wax
 * would mean a revision and a fresh signature for something nobody is negotiating. But
 * "it is on the other document" is not an answer to "where did the two bottles I just
 * added go", so they are shown here, marked for what they are.
 */
@Composable
private fun ColumnScope.BillExtrasSection(s: QuoteState, vm: QuoteViewModel, extras: List<QuoteLine>) {
    // Priced exactly as every other line on the screen is — see QuoteViewModel.lineTotals.
    val t = vm.lineTotals(s, extras)
    Spacer(Modifier.height(4.dp))
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("ALSO ON THEIR BILL", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.5.sp, color = Accent)
        Box(Modifier.weight(1f).height(1.dp).background(AccentLine))
        Text(
            "${extras.size} item${if (extras.size == 1) "" else "s"}",
            fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.5.sp, color = TextMuted,
        )
    }
    extras.forEachIndexed { i, l ->
        // The ledger's ex-VAT line amount (owner decision, 2026-08-14).
        val lineTotal = t.lineExclCents.getOrNull(i) ?: 0L
        Row(
            Modifier.fillMaxWidth().background(AccentSoft, RoundedCornerShape(12.dp))
                .border(1.dp, AccentLine, RoundedCornerShape(12.dp))
                .padding(horizontal = 14.dp, vertical = 13.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(l.title, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = TextPrimary)
                Text(
                    "×${l.qty}${if (l.unitLabel.isNotBlank()) " ${l.unitLabel}" else ""}  ·  picked up at the counter",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted,
                )
            }
            Text(formatMUR(lineTotal), fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = TextPrimary)
        }
    }
}

/** The catalogue's categories, with their own search — lifted from Checkout so the two
 *  screens browse the same catalogue the same way. */
@Composable
private fun CategoryRail(s: QuoteState, vm: QuoteViewModel) {
    val counts = vm.catCounts(s)
    Column(Modifier.width(210.dp).fillMaxHeight().card(14)) {
        // Products / Services toggle (mirrors the web builder). A detailing quote usually
        // starts with the WORK, so services are one tap away, not buried in the categories.
        Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            KindFilter.entries.forEach { k ->
                val on = s.kindFilter == k
                Box(
                    Modifier.weight(1f).height(34.dp)
                        .background(if (on) Accent else InsetAlt, RoundedCornerShape(9.dp))
                        .clickable { vm.setKindFilter(k) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(k.label, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp,
                        color = if (on) AccentInk else TextSecondary, maxLines = 1)
                }
            }
        }
        Row(Modifier.fillMaxWidth().height(32.dp).padding(start = 13.dp, end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("CATEGORIES", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.4.sp)
        }
        FilledInput(
            value = s.catQuery, onValueChange = vm::setCatQuery,
            placeholder = "Search…",
            modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, bottom = 8.dp),
            height = 38.dp, bg = InsetAlt, fontSize = 13.sp, leadingSearch = true,
        )
        LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
            items(vm.tabs(s), key = { it }) { c ->
                val on = c == s.tab
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 46.dp).height(IntrinsicSize.Min)
                        .background(if (on) AccentSoft else Color.Transparent)
                        .clickable { vm.setTab(c) },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // selection is never colour alone
                    Box(Modifier.width(3.dp).fillMaxHeight().background(if (on) Accent else Color.Transparent))
                    Text(
                        c, color = if (on) Accent else TextPrimary, fontFamily = Barlow,
                        fontWeight = FontWeight.Bold, fontSize = 14.5.sp, lineHeight = 17.sp,
                        maxLines = 2, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f).padding(start = 10.dp, top = 9.dp, bottom = 9.dp),
                    )
                    Text(
                        (counts[c] ?: 0).toString(), color = TextMuted, fontFamily = Mono, fontSize = 11.5.sp,
                        modifier = Modifier.padding(start = 5.dp, end = 10.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun PickerChip(label: String, on: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) = Box(
    modifier.height(38.dp)
        .background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(19.dp))
        .border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(19.dp))
        .clickable(onClick = onClick).padding(horizontal = 14.dp),
    contentAlignment = Alignment.Center,
) {
    Text(label, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = if (on) Accent else TextPrimary, maxLines = 1)
}

/** Pick the day the car comes in. The Material picker speaks midnight-UTC millis. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StartDatePicker(s: QuoteState, vm: QuoteViewModel) {
    val st = rememberDatePickerState(initialSelectedDateMillis = s.startAt ?: System.currentTimeMillis())
    DatePickerDialog(
        onDismissRequest = vm::closePickers,
        confirmButton = {
            Text(
                "Set date", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Accent,
                modifier = Modifier.clickable { st.selectedDateMillis?.let { vm.pickDate(it) } ?: vm.closePickers() }.padding(14.dp),
            )
        },
        dismissButton = {
            Text(
                "Cancel", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary,
                modifier = Modifier.clickable { vm.closePickers() }.padding(14.dp),
            )
        },
    ) { DatePicker(state = st) }
}

/** Pick the hour the car comes in — the clock face, not a fixed list of slots. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StartTimePicker(s: QuoteState, vm: QuoteViewModel) {
    val now = java.time.LocalTime.now()
    val at = s.startAt?.let { java.time.Instant.ofEpochMilli(it).atZone(java.time.ZoneId.systemDefault()).toLocalTime() } ?: now
    val st = rememberTimePickerState(initialHour = at.hour, initialMinute = at.minute, is24Hour = true)
    Dialog(onDismissRequest = vm::closePickers) {
        Column(Modifier.card().padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("Start time", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 21.sp, color = TextPrimary)
            TimePicker(state = st)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                OutlineBtn("Cancel", Modifier.weight(1f), 48) { vm.closePickers() }
                FillBtn("Set time", Modifier.weight(1f), 48) { vm.pickTime(st.hour, st.minute) }
            }
        }
    }
}

/** Render the signature strokes to a white-background PNG at the pad's own pixel size. */
private fun strokesToPng(strokes: List<List<Offset>>, w: Int, h: Int, strokePx: Float): ByteArray {
    val bmp = android.graphics.Bitmap.createBitmap(w.coerceAtLeast(1), h.coerceAtLeast(1), android.graphics.Bitmap.Config.ARGB_8888)
    val canvas = android.graphics.Canvas(bmp)
    canvas.drawColor(android.graphics.Color.WHITE)
    val paint = android.graphics.Paint().apply {
        color = android.graphics.Color.rgb(16, 26, 36)
        strokeWidth = strokePx
        style = android.graphics.Paint.Style.STROKE
        strokeCap = android.graphics.Paint.Cap.ROUND
        strokeJoin = android.graphics.Paint.Join.ROUND
        isAntiAlias = true
    }
    strokes.forEach { pts ->
        if (pts.size > 1) {
            val p = android.graphics.Path()
            p.moveTo(pts[0].x, pts[0].y)
            for (i in 1 until pts.size) p.lineTo(pts[i].x, pts[i].y)
            canvas.drawPath(p, paint)
        }
    }
    val out = java.io.ByteArrayOutputStream()
    bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
    bmp.recycle()
    return out.toByteArray()
}

// ── shared bits (local to quote) ──────────────────────────────────────────────
@Composable private fun TotalLine(label: String, value: String, color: Color) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = color)
        Spacer(Modifier.weight(1f))
        Text(value, fontFamily = Mono, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = color)
    }
}
@Composable private fun MiniLabel(t: String) = Text(t, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, letterSpacing = 1.4.sp, color = TextMuted)
@Composable private fun StepBtn(t: String, onClick: () -> Unit) = Box(Modifier.size(40.dp).background(InsetAlt, RoundedCornerShape(10.dp)).clickable(onClick = onClick), contentAlignment = Alignment.Center) { Text(t, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = TextPrimary) }
@Composable private fun OutlineBtn(text: String, modifier: Modifier = Modifier, h: Int = 44, onClick: () -> Unit) = Box(modifier.height(h.dp).border(1.dp, Color(0x2E101A24), RoundedCornerShape(if (h >= 50) 13.dp else 12.dp)).clickable(onClick = onClick).padding(horizontal = 16.dp), contentAlignment = Alignment.Center) { Text(text, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
@Composable private fun FillBtn(text: String, modifier: Modifier = Modifier, h: Int = 46, onClick: () -> Unit) = Box(modifier.height(h.dp).background(Accent, RoundedCornerShape(13.dp)).clickable(onClick = onClick), contentAlignment = Alignment.Center) { Text(text, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = AccentInk) }

@Composable private fun StatusChip(status: String) {
    val (bg, fg, label) = when (status.lowercase()) {
        "accepted" -> Triple(Color(0x261FA361), Success, "ACCEPTED")
        "issued" -> Triple(AccentSoft, Accent, "SENT")
        "billed" -> Triple(AccentSoft, Accent, "BILLED")
        "declined", "expired" -> Triple(Color(0x1FD63A3A), Danger, status.uppercase())
        else -> Triple(InsetAlt, TextSecondary, "DRAFT")
    }
    Box(Modifier.height(24.dp).background(bg, RoundedCornerShape(12.dp)).padding(horizontal = 10.dp), contentAlignment = Alignment.Center) {
        Text(label, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, letterSpacing = 0.5.sp, color = fg)
    }
}

@Composable private fun Modifier.horizontalScrollRow(): Modifier = this.horizontalScroll(rememberScrollState())

// Message presets for the post-accept send dialog — pick one, then edit freely.
private val SEND_NOTE_PRESETS = listOf(
    "Thank you" to "Thank you for your business.",
    "As discussed" to "As discussed — please review and let us know if you have any questions.",
    "Reminder" to "A gentle reminder regarding this document. We remain at your service.",
)


/**
 * Who is this quote for? Shown when a quote is started from the list rather than from
 * reception, where intake has already established the customer and the car.
 *
 * The car is OPTIONAL: a price for "a full detail on a Hilux" is a real quote before anyone
 * has taken a registration, and forcing a vehicle here would push staff into inventing one
 * (which is how a job ended up against a car plated "NIL").
 */
@Composable
private fun QuoteCustomerPicker(s: QuoteState, vm: QuoteViewModel) {
    Dialog(onDismissRequest = { if (s.customerId != null) vm.closePicker() else vm.back() }) {
        Column(
            Modifier.width(560.dp).heightIn(max = 620.dp)
                .background(CardBg, RoundedCornerShape(18.dp)).border(1.dp, Hairline, RoundedCornerShape(18.dp))
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                if (s.customerId == null) "WHO IS THIS QUOTE FOR?" else "WHICH CAR?",
                fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 21.sp, letterSpacing = 1.2.sp, color = TextPrimary,
            )

            if (s.customerId == null) {
                FilledInput(
                    value = s.pickQuery, onValueChange = vm::setPickQuery,
                    placeholder = "Search name, phone or plate…",
                    modifier = Modifier.fillMaxWidth(), height = 48.dp, bg = Inset, leadingSearch = true,
                )
                if (s.pickSearching) Text("Searching…", fontFamily = Barlow, fontSize = 12.sp, color = TextMuted)
                if (s.pickQuery.isNotBlank() && s.pickResults.isEmpty() && !s.pickSearching) {
                    Text(
                        "Nobody found.",
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = TextMuted,
                    )
                }
                // Quoting over the phone is exactly when the customer is NOT on file yet, so
                // sending staff to Intake to create one and come back is the wrong answer.
                if (s.newCustOpen) {
                    Column(
                        Modifier.fillMaxWidth().background(Inset, RoundedCornerShape(12.dp))
                            .border(1.dp, Hairline, RoundedCornerShape(12.dp)).padding(13.dp),
                        verticalArrangement = Arrangement.spacedBy(9.dp),
                    ) {
                        Text("NEW CUSTOMER", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.2.sp, color = TextMuted)
                        FilledInput(s.newCustName, vm::setNewCustName, "Full name", Modifier.fillMaxWidth(), height = 46.dp, bg = CardBg)
                        FilledInput(s.newCustPhone, vm::setNewCustPhone, "Phone — prefills the WhatsApp quote", Modifier.fillMaxWidth(), height = 46.dp, bg = CardBg)
                        FilledInput(s.newCustEmail, vm::setNewCustEmail, "Email — prefills the emailed quote", Modifier.fillMaxWidth(), height = 46.dp, bg = CardBg)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(
                                Modifier.weight(1f).height(44.dp).border(1.dp, Hairline, RoundedCornerShape(11.dp))
                                    .clickable { vm.toggleNewCust(false) },
                                contentAlignment = Alignment.Center,
                            ) { Text("Cancel", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextSecondary) }
                            val canSave = s.newCustName.isNotBlank() && !s.busy
                            Box(
                                Modifier.weight(1.4f).height(44.dp)
                                    .background(if (canSave) Accent else InsetAlt, RoundedCornerShape(11.dp))
                                    .clickable(enabled = canSave) { vm.saveNewCustomer() },
                                contentAlignment = Alignment.Center,
                            ) { Text(if (s.busy) "Saving…" else "Add customer", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp, color = if (canSave) AccentInk else TextMuted) }
                        }
                        s.error?.let { Text(it, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = Danger) }
                    }
                } else {
                    Box(
                        Modifier.fillMaxWidth().height(46.dp).border(1.5.dp, AccentLine, RoundedCornerShape(12.dp))
                            .clickable { vm.toggleNewCust(true) },
                        contentAlignment = Alignment.Center,
                    ) { Text("+ New customer", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Accent) }
                }
                LazyColumn(Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(s.pickResults, key = { it.id }) { c ->
                        Row(
                            Modifier.fillMaxWidth().background(Inset, RoundedCornerShape(11.dp))
                                .border(1.dp, Hairline, RoundedCornerShape(11.dp))
                                .clickable { vm.pickQuoteCustomer(c) }.padding(horizontal = 13.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(c.name, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                // The phone is what tells two identical names apart. Four
                                // "Lucas Lutchmoodoo" records exist, two of them with no car,
                                // and picking the wrong one is how a job lands on the wrong record.
                                Text(c.phone ?: "no phone on file", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = TextMuted)
                            }
                        }
                    }
                }
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    Text(s.who, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = TextPrimary, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    // Back to the customer list — picking the wrong one of several same-named
                    // records should not mean cancelling out of the whole dialog.
                    Box(
                        Modifier.height(36.dp).border(1.dp, Hairline, RoundedCornerShape(10.dp))
                            .clickable { vm.clearPickedCustomer() }.padding(horizontal = 12.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("Change", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextSecondary) }
                }
                if (s.pickVehicles.isEmpty() && !s.newVehOpen) {
                    Text(
                        "No car on this customer yet.",
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, color = TextMuted,
                    )
                }
                // A customer created a moment ago has no car by definition, and a quote for a
                // car nobody has registered is how a placeholder plate gets invented.
                if (s.newVehOpen) {
                    Column(
                        Modifier.fillMaxWidth().background(Inset, RoundedCornerShape(12.dp))
                            .border(1.dp, Hairline, RoundedCornerShape(12.dp)).padding(13.dp),
                        verticalArrangement = Arrangement.spacedBy(9.dp),
                    ) {
                        Text("NEW CAR", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.2.sp, color = TextMuted)
                        FilledInput(s.newVehPlate, vm::setNewVehPlate, "Plate — e.g. 2211 MR 23", Modifier.fillMaxWidth(), height = 46.dp, bg = CardBg)
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilledInput(s.newVehMake, vm::setNewVehMake, "Make", Modifier.weight(1f), height = 46.dp, bg = CardBg)
                            FilledInput(s.newVehModel, vm::setNewVehModel, "Model", Modifier.weight(1f), height = 46.dp, bg = CardBg)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(
                                Modifier.weight(1f).height(44.dp).border(1.dp, Hairline, RoundedCornerShape(11.dp))
                                    .clickable { vm.toggleNewVeh(false) },
                                contentAlignment = Alignment.Center,
                            ) { Text("Cancel", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextSecondary) }
                            val canSave = s.newVehPlate.isNotBlank() && !s.busy
                            Box(
                                Modifier.weight(1.4f).height(44.dp)
                                    .background(if (canSave) Accent else InsetAlt, RoundedCornerShape(11.dp))
                                    .clickable(enabled = canSave) { vm.saveNewVehicle() },
                                contentAlignment = Alignment.Center,
                            ) { Text(if (s.busy) "Saving…" else "Add car", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp, color = if (canSave) AccentInk else TextMuted) }
                        }
                        s.error?.let { Text(it, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = Danger) }
                    }
                } else {
                    Box(
                        Modifier.fillMaxWidth().height(46.dp).border(1.5.dp, AccentLine, RoundedCornerShape(12.dp))
                            .clickable { vm.toggleNewVeh(true) },
                        contentAlignment = Alignment.Center,
                    ) { Text("+ Add car", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = Accent) }
                }
                LazyColumn(Modifier.weight(1f).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(s.pickVehicles, key = { it.id }) { v ->
                        // TICK the cars, like reception does — one customer, as many cars as the
                        // quote covers. The dialog stays open so several can be ticked in one
                        // pass; unticking drops the car and its charges fall back to no car.
                        val ticked = s.cars.any { it.id == v.id }
                        Row(
                            Modifier.fillMaxWidth().background(if (ticked) AccentSoft else Inset, RoundedCornerShape(11.dp))
                                .border(if (ticked) 1.5.dp else 1.dp, if (ticked) AccentLine else Hairline, RoundedCornerShape(11.dp))
                                .clickable { vm.toggleQuoteCar(v) }.padding(horizontal = 13.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                Modifier.size(22.dp).background(if (ticked) Accent else Color.Transparent, RoundedCornerShape(6.dp))
                                    .border(if (ticked) 0.dp else 1.5.dp, if (ticked) Color.Transparent else Color(0x35101A24), RoundedCornerShape(6.dp)),
                                contentAlignment = Alignment.Center,
                            ) { if (ticked) Text("✓", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp, color = AccentInk) }
                            Box(Modifier.background(Plate, RoundedCornerShape(5.dp)).padding(horizontal = 8.dp, vertical = 3.dp)) {
                                Text(v.plate, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = Color(0xFF151208))
                            }
                            Spacer(Modifier.width(10.dp))
                            Text(
                                listOfNotNull(v.make, v.model, v.colour).joinToString(" "),
                                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.5.sp, color = TextSecondary,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                    // Clearing the car off a quotation that covers several would strand their
                    // charges under plates with no section — "no car" is only offered while
                    // there is at most one to clear.
                    if (s.cars.size <= 1) {
                        item {
                            Box(
                                Modifier.fillMaxWidth().height(46.dp).dashedBorder(Color(0x40101A24), 11.dp)
                                    .clickable { vm.pickQuoteVehicle(null) },
                                contentAlignment = Alignment.Center,
                            ) { Text("No car yet — quote anyway", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextSecondary) }
                        }
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(
                    Modifier.weight(1f).height(48.dp).border(1.dp, Hairline, RoundedCornerShape(13.dp))
                        .clickable { if (s.customerId != null) vm.closePicker() else vm.back() },
                    contentAlignment = Alignment.Center,
                    // Ticking applies live, so closing IS confirming — and once a
                    // customer is picked this reads as what it is: OK, not Skip.
                ) { Text(if (s.customerId != null) "OK" else "Cancel", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
            }
        }
    }
}

/**
 * What an Update is about to do to the money.
 *
 * Correcting a revision is quiet everywhere else — the crew, the booking and the signature
 * all stay as they were. The bill does not: where the job already carries an issued or paid
 * one, accepting the new price VOIDS it and re-raises it, carrying any deposit across. That
 * is a real fiscal document being retired on one tap, so it is named, with its number and
 * both totals, before anything happens.
 */
@Composable
private fun UpdateRevisionDialog(s: QuoteState, vm: QuoteViewModel) {
    val bill = s.updateBill
    Dialog(onDismissRequest = vm::cancelUpdate) {
        Column(
            Modifier.width(470.dp).background(CardBg, RoundedCornerShape(18.dp))
                .border(1.dp, Hairline, RoundedCornerShape(18.dp)).padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                "THIS RE-PRICES THEIR BILL",
                fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 21.sp, letterSpacing = 1.sp, color = TextPrimary,
            )
            Text(
                buildString {
                    append(bill?.number ?: "The bill on this job")
                    append(" for ")
                    append(formatMUR(mu.carfection.pos.core.money.rupeesToCents(bill?.totalIncl ?: 0.0)))
                    append(" will be voided and re-issued at ")
                    append(formatMUR(vm.totals(s).totalCents))
                    append(". ")
                    // A deposit is not lost, and saying so stops the operator collecting twice.
                    if ((bill?.amountPaid ?: 0.0) > 0.0) {
                        append("The ")
                        append(formatMUR(mu.carfection.pos.core.money.rupeesToCents(bill?.amountPaid ?: 0.0)))
                        append(" already paid moves across to the new bill — do not collect it again. ")
                    }
                    append("The quotation keeps its crew, its booking and the signature already on it.")
                },
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.5.sp, lineHeight = 18.sp, color = TextSecondary,
            )
            Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                OutlineBtn("Cancel", Modifier.weight(1f), 48) { vm.cancelUpdate() }
                Box(
                    Modifier.weight(1.4f).height(48.dp).background(Accent, RoundedCornerShape(13.dp))
                        .clickable(enabled = !s.busy) { vm.confirmUpdate() },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        if (s.busy) "Updating…" else "Update and re-bill",
                        fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.5.sp, color = AccentInk,
                    )
                }
            }
        }
    }
}

/**
 * The customer said no.
 *
 * Declined, not void. Both retire the quote, but they are different facts: a decline is a
 * lost sale worth counting, a void is paperwork raised in error. Every "no" the shop has
 * ever recorded went down as void, so the one number the owner wants — how many quotes do
 * we lose, and why — was never there to read. The reason is optional: an unexplained loss
 * is still worth more than a loss filed as a clerical mistake.
 */
@Composable
private fun DeclineQuoteDialog(s: QuoteState, vm: QuoteViewModel) {
    Dialog(onDismissRequest = vm::cancelDecline) {
        Column(
            Modifier.width(470.dp).background(CardBg, RoundedCornerShape(18.dp))
                .border(1.dp, Hairline, RoundedCornerShape(18.dp)).padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                "CUSTOMER DECLINED?",
                fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 21.sp, letterSpacing = 1.sp, color = TextPrimary,
            )
            Text(
                buildString {
                    append(s.ref)
                    append(" for ")
                    append(s.who.ifBlank { "this customer" })
                    s.vehPlate?.let { append(" ($it)") }
                    append(" will be marked declined and leave the quotes list. ")
                    append("It stays on the record as a quotation the shop lost — revise it instead if they only want a different price.")
                },
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.5.sp, lineHeight = 18.sp, color = TextSecondary,
            )
            MiniLabel("WHY, IF THEY SAID (OPTIONAL)")
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                listOf("Too expensive", "Going elsewhere", "Not now").forEach { preset ->
                    val on = s.declineReason == preset
                    Box(
                        Modifier.weight(1f).height(34.dp)
                            .background(if (on) AccentSoft else Inset, RoundedCornerShape(10.dp))
                            .border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(10.dp))
                            .clickable { vm.setDeclineReason(if (on) "" else preset) },
                        contentAlignment = Alignment.Center,
                    ) { Text(preset, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = if (on) Accent else TextSecondary) }
                }
            }
            FilledInput(
                value = s.declineReason, onValueChange = vm::setDeclineReason,
                placeholder = "Or type what they said…", modifier = Modifier.fillMaxWidth(), bg = Inset,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(
                    Modifier.weight(1f).height(50.dp).border(1.dp, Hairline, RoundedCornerShape(13.dp)).clickable { vm.cancelDecline() },
                    contentAlignment = Alignment.Center,
                ) { Text("Keep it", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
                Box(
                    Modifier.weight(1.2f).height(50.dp).background(Danger, RoundedCornerShape(13.dp))
                        .clickable(enabled = !s.busy) { vm.declineThisQuote() },
                    contentAlignment = Alignment.Center,
                ) { Text(if (s.busy) "Working…" else "Mark declined", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Color.White) }
            }
            // The other kind of no: this quotation should never have existed. Kept out of the
            // way, because it is rare and it is not a lost sale.
            Text(
                "Raised in error instead? Void it →",
                fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = TextMuted,
                modifier = Modifier.clickable { vm.cancelDecline(); vm.askDelete() },
            )
        }
    }
}

/**
 * Discarding is destructive and irreversible, so it is never one tap — and it names what is
 * about to go, because "are you sure?" on its own tells nobody anything.
 */
@Composable
private fun DiscardDraftDialog(s: QuoteState, vm: QuoteViewModel) {
    Dialog(onDismissRequest = vm::cancelDelete) {
        Column(
            Modifier.width(460.dp).background(CardBg, RoundedCornerShape(18.dp))
                .border(1.dp, Hairline, RoundedCornerShape(18.dp)).padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val isDraft = s.status == "draft"
            // Sent but never signed is a different story from signed and abandoned: the first
            // is a customer saying no, the second is one who agreed and vanished. Same void
            // underneath, but asking the wrong question makes staff hesitate over the right button.
            val signed = s.signed || s.status == "accepted"
            Text(
                when {
                    isDraft -> "DISCARD THIS DRAFT?"
                    signed -> "CUSTOMER NEVER CAME BACK?"
                    else -> "CANCEL THIS QUOTATION?"
                },
                fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 21.sp, letterSpacing = 1.sp, color = TextPrimary,
            )
            Text(
                buildString {
                    if (isDraft) {
                        append("The draft for ")
                        append(s.who.ifBlank { "this customer" })
                        s.vehPlate?.let { append(" ($it)") }
                        append(" and its ")
                        append(s.lines.size)
                        append(if (s.lines.size == 1) " line" else " lines")
                        append(" will be deleted. This cannot be undone.")
                    } else {
                        // Not "deleted": it has a number, so what the customer was shown — or
                        // agreed to — stays on the record.
                        append(s.ref)
                        append(" for ")
                        append(s.who.ifBlank { "this customer" })
                        s.vehPlate?.let { append(" ($it)") }
                        append(" will be marked void and drop off the quotes list. ")
                        append(
                            if (signed) "It stays on the record as what was agreed, and no job is created."
                            else "It stays on the record as what the customer was quoted. Revise instead if they want a different price.",
                        )
                    }
                },
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.5.sp, lineHeight = 18.sp, color = TextSecondary,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(
                    Modifier.weight(1f).height(50.dp).border(1.dp, Hairline, RoundedCornerShape(13.dp)).clickable { vm.cancelDelete() },
                    contentAlignment = Alignment.Center,
                ) { Text("Keep it", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
                Box(
                    Modifier.weight(1.2f).height(50.dp).background(Danger, RoundedCornerShape(13.dp))
                        .clickable(enabled = !s.busy) { if (isDraft) vm.deleteDraft() else vm.voidThisQuote() },
                    contentAlignment = Alignment.Center,
                ) { Text(if (s.busy) "Working…" else if (isDraft) "Discard" else "Mark void", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Color.White) }
            }
        }
    }
}

/**
 * Who is on the car. Tap to add or remove, first one on is the lead — the same rule and the
 * same chips as the jobs board, and shared between the accept panel and the "Create job"
 * step so a crew picked in either place behaves identically.
 */
@Composable
private fun CrewChips(s: QuoteState, vm: QuoteViewModel) {
    MiniLabel(if (s.crew.size > 1) "CREW — TAP TO ADD OR REMOVE" else "ASSIGN TECHNICIAN — TAP MORE THAN ONE FOR A CREW")
    if (s.technicians.isEmpty()) Text("No active technicians — assign later from the job.", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextMuted)
    Row(Modifier.fillMaxWidth().horizontalScrollRow(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        s.technicians.forEach { u ->
            val on = u.id in s.crew
            val isLead = s.crew.firstOrNull() == u.id && s.crew.size > 1
            Row(Modifier.height(42.dp).background(if (on) AccentSoft else Color(0xFFF6F8FA), RoundedCornerShape(21.dp)).border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(21.dp)).clickable { vm.pickTech(u.id) }.padding(start = 6.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                // Grey when off the job — with several chips selectable, colour alone has
                // to say who is actually on it.
                Box(Modifier.size(30.dp).background(if (on) Accent else Color(0xFFBAC4CE), CircleShape), contentAlignment = Alignment.Center) { Text(u.displayName.take(1).uppercase(), fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, color = AccentInk) }
                Text(u.displayName.replace(Regex("\\s*\\(.*\\)$"), ""), fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextPrimary)
                // Worth saying only once there is a crew for someone to lead.
                if (isLead) Text("LEAD", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 8.5.sp, letterSpacing = 0.6.sp, color = Accent)
            }
        }
    }
}
