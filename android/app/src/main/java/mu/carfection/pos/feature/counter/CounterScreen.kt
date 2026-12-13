package mu.carfection.pos.feature.counter

import mu.carfection.pos.ui.theme.Brand
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.requiredHeight
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalance
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.hilt.navigation.compose.hiltViewModel
import mu.carfection.pos.R
import mu.carfection.pos.core.data.DiscountMode
import mu.carfection.pos.core.data.PayMethod
import mu.carfection.pos.core.money.centsToPlainText
import mu.carfection.pos.core.money.formatMUR
import mu.carfection.pos.core.money.shelfCents
import mu.carfection.pos.core.money.lineAllowanceCents
import mu.carfection.pos.core.money.lineExclCents
import mu.carfection.pos.core.money.parseMoneyToCents
import mu.carfection.pos.core.money.rupeesToCents
import androidx.compose.ui.platform.LocalConfiguration
import mu.carfection.pos.ui.COMPACT_BREAKPOINT_DP
import mu.carfection.pos.ui.FilledInput
import mu.carfection.pos.ui.OwnerOverrideDialog
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.Accent
import mu.carfection.pos.ui.theme.AccentInk
import mu.carfection.pos.ui.theme.AccentLine
import mu.carfection.pos.ui.theme.AccentSoft
import mu.carfection.pos.ui.theme.CardBg
import mu.carfection.pos.ui.theme.Condensed
import mu.carfection.pos.ui.theme.Danger
import mu.carfection.pos.ui.theme.Hairline
import mu.carfection.pos.ui.theme.Inset
import mu.carfection.pos.ui.theme.InsetAlt
import mu.carfection.pos.ui.theme.Mono
import mu.carfection.pos.ui.theme.Plate
import mu.carfection.pos.ui.theme.ScreenBg
import mu.carfection.pos.ui.theme.Success
import mu.carfection.pos.ui.theme.TextMuted
import mu.carfection.pos.ui.theme.TextPrimary
import mu.carfection.pos.ui.theme.TextSecondary
import mu.carfection.pos.ui.theme.Tile
import mu.carfection.pos.ui.theme.Warning

@Composable
fun CounterScreen(
    onOpenTill: () -> Unit,
    onOpenSettlement: () -> Unit,
    onGoQuotes: () -> Unit = {},
    onGoJobs: () -> Unit = {},
    viewModel: CounterViewModel = hiltViewModel(),
) {
    val s by viewModel.state.collectAsState()
    LaunchedEffect(Unit) { viewModel.loadLists() } // refresh outstanding/paid on entry
    LaunchedEffect(Unit) { viewModel.refreshTill() } // the till may have just been opened
    // The small drawer-tablet: start with the category rail tucked away — the grid and
    // the cart need the width more than the rail does. The « toggle still brings it back.
    val compactScreen = LocalConfiguration.current.screenWidthDp < COMPACT_BREAKPOINT_DP
    LaunchedEffect(Unit) { if (compactScreen && viewModel.state.value.railOpen) viewModel.toggleRail() }

    // The tyre centre's flavor draws its own Till and Paid screens (TyreTill.kt); Carfectionist's
    // TYRE_TILL is false, so everything below is its checkout exactly as before.
    if (TYRE_TILL && s.done != null) TyrePaid(s, viewModel)
    else if (TYRE_TILL && s.mode == CheckoutMode.WALKIN) TyreTill(s, viewModel, onOpenTill)
    else Column(Modifier.fillMaxSize().background(ScreenBg).padding(14.dp)) {
        // ── top bar (handoff: constant CHECKOUT title, caption swaps by mode) ─
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("CHECKOUT", color = TextPrimary, fontFamily = Condensed, fontSize = 24.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
            Spacer(Modifier.width(12.dp))
            Text(
                if (s.mode == CheckoutMode.WALKIN) "Counter sale — add products, then record payment" else "Collect payment — job invoices & counter sales",
                color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp,
            )
            Spacer(Modifier.width(16.dp))
            val till = s.till
            Chip(
                text = if (till != null) "Till open · float ${formatMUR(mu.carfection.pos.core.money.rupeesToCents(till.openingFloat))}" else "Till closed — open it",
                color = if (till != null) Success else Warning,
                onClick = onOpenTill,
            )
            Spacer(Modifier.width(8.dp))
            Chip(text = "Settlement", color = TextSecondary, onClick = onOpenSettlement)
        }
        Spacer(Modifier.height(12.dp))

        if (s.mode == CheckoutMode.LIST) CollectList(s, viewModel, onGoQuotes, onGoJobs)
        else Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            // ── vertical category rail (collapsible; scrolls independently) ──────
            // Wider + bolder than the designer's 190dp/12.5sp: the owner reads this rail
            // at arm's length across a counter, and the collapsible nav rail bought the
            // width back (Cashmag's list is the legibility benchmark here).
            if (s.railOpen) Column(
                Modifier.width(225.dp).fillMaxHeight()
                    .background(CardBg, RoundedCornerShape(14.dp))
                    .border(1.dp, Hairline, RoundedCornerShape(14.dp)),
            ) {
                Row(
                    Modifier.fillMaxWidth().height(40.dp).clickable { viewModel.toggleRail() }.padding(start = 13.dp, end = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("CATEGORIES", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.4.sp, modifier = Modifier.weight(1f))
                    Text("«", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                }
                FilledInput(
                    value = s.catQuery, onValueChange = viewModel::setCatQuery,
                    placeholder = "Search…",
                    modifier = Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, bottom = 8.dp),
                    height = 38.dp, bg = InsetAlt, fontSize = 13.sp, leadingSearch = true,
                )
                LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
                    items(s.categories, key = { it }) { c ->
                        val on = c == s.tab
                        Row(
                            Modifier.fillMaxWidth().heightIn(min = 46.dp).height(IntrinsicSize.Min)
                                .background(if (on) AccentSoft else Color.Transparent)
                                .clickable { viewModel.setTab(c) },
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            // active indicator — selection is never colour alone
                            Box(Modifier.width(3.dp).fillMaxHeight().background(if (on) Accent else Color.Transparent))
                            Text(
                                c, color = if (on) Accent else TextPrimary, fontFamily = Barlow,
                                fontWeight = FontWeight.Bold, fontSize = 15.sp, lineHeight = 18.sp,
                                maxLines = 2, overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f).padding(start = 11.dp, top = 10.dp, bottom = 10.dp),
                            )
                            Text(
                                (s.catCounts[c] ?: 0).toString(), color = TextMuted, fontFamily = Mono, fontSize = 12.sp,
                                modifier = Modifier.padding(start = 6.dp, end = 11.dp),
                            )
                        }
                    }
                }
            }
            else Column(
                // collapsed: a slim strip — chevron to reopen + a dot when a filter is active
                Modifier.width(40.dp).fillMaxHeight()
                    .background(CardBg, RoundedCornerShape(14.dp))
                    .border(1.dp, Hairline, RoundedCornerShape(14.dp))
                    .clickable { viewModel.toggleRail() },
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("»", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, modifier = Modifier.padding(top = 11.dp))
                if (s.tab != "All") Box(Modifier.padding(top = 10.dp).size(8.dp).background(Accent, CircleShape))
            }

            // ── products: search + ad-hoc + grid + cancel ────────────────────────
            Column(Modifier.weight(42f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilledInput(
                        value = s.query, onValueChange = viewModel::setQuery,
                        placeholder = "Search or scan…",
                        modifier = Modifier.weight(1f), height = 52.dp, bg = CardBg, leadingSearch = true,
                    )
                    // always-visible ad-hoc entry (was buried at the end of the grid)
                    Row(
                        Modifier.height(52.dp).dashedBorder(Color(0x400F1A24), 11.dp).clickable { viewModel.openAdhoc() }.padding(horizontal = 13.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text("+", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        Text("Ad-hoc", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    }
                }
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 140.dp),
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(9.dp),
                    verticalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    items(s.products, key = { it.id }) { p ->
                        ProductTile(
                            p = p,
                            inCartQty = s.cart.firstOrNull { it.product.id == p.id }?.qty?.toInt(),
                            onHand = s.onHand[p.id],
                            inclVat = s.pricesInclVat,
                        ) { viewModel.add(p) }
                    }
                }
                Box(
                    Modifier.fillMaxWidth().height(46.dp)
                        .border(1.dp, Color(0x59D63A3A), RoundedCornerShape(12.dp))
                        .clickable { viewModel.backToList() },
                    contentAlignment = Alignment.Center,
                ) { Text("✕ Cancel counter sale", color = Danger, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp) }
            }

            // ── right (54fr): the bill — header · lines · totals ──────────────
            Column(
                Modifier.weight(54f).fillMaxHeight()
                    .background(CardBg, RoundedCornerShape(16.dp))
                    .border(1.dp, Hairline, RoundedCornerShape(16.dp)),
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 17.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp),
                ) {
                    Text("NEW SALE", color = TextPrimary, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 19.sp, letterSpacing = 1.2.sp)
                    Box(Modifier.height(25.dp).background(InsetAlt, RoundedCornerShape(13.dp)).padding(horizontal = 11.dp), contentAlignment = Alignment.Center) {
                        Text("UNPAID", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, letterSpacing = 0.6.sp)
                    }
                    Spacer(Modifier.weight(1f))
                    Text("Counter sale", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                }
                Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
                // customer (functional addition — needed for credit sales; optional otherwise)
                Column(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 10.dp)) {
                    FilledInput(
                        value = s.customerText, onValueChange = viewModel::setCustomerText,
                        placeholder = if (s.method == PayMethod.CREDIT) "Pick the customer (required for credit)" else "Customer (optional)",
                        modifier = Modifier.fillMaxWidth(), height = 40.dp, bg = Inset,
                    )
                    s.customerMatches.forEach { c ->
                        Text(
                            c.name, color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.fillMaxWidth().clickable { viewModel.pickCustomer(c) }.padding(horizontal = 10.dp, vertical = 8.dp),
                        )
                    }
                }
                LazyColumn(
                    Modifier.weight(1f).padding(horizontal = 14.dp, vertical = 11.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    itemsIndexed(s.cart, key = { _, it -> it.product.id }) { i, l ->
                        Column(Modifier.fillMaxWidth().background(if (l.expanded) InsetAlt else Tile, RoundedCornerShape(11.dp)).border(1.dp, Color(0x0F0F1A24), RoundedCornerShape(11.dp))) {
                            Row(
                                Modifier.fillMaxWidth().clickable { viewModel.toggleLine(l.product.id) }.padding(horizontal = 11.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(l.product.name, color = TextPrimary, fontFamily = Barlow, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    val discountNote = when {
                                        l.discountMode == DiscountMode.PCT && l.discountPct > 0 -> "  ·  −${l.discountPct}%"
                                        l.discountMode == DiscountMode.AMT && l.discountAmtCents > 0 -> "  ·  −${formatMUR(l.discountAmtCents)}"
                                        else -> ""
                                    }
                                    // A flagged line's stored unit IS the shelf figure — show it as
                                    // stored; re-grossing it would print the "× Rs 1,150" that made a
                                    // typed 1000 look like 1000.01 (20260812000020).
                                    val unitShown = shelfCents(l.product.sellingPriceCents, l.product.vatRatePct, s.pricesInclVat, l.priceInclusive)
                                    Text(
                                        "${l.qty.toInt()} × ${formatMUR(unitShown)}" + discountNote +
                                            (if (l.isAdhoc) "  ·  ad-hoc" else ""),
                                        color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp,
                                    )
                                }
                                Text(formatMUR(if (s.pricesInclVat) s.rowGrossCents(i) else s.docTotals.lineExclCents[i]), color = TextPrimary, fontFamily = Mono, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
                                Box(
                                    Modifier.size(36.dp).background(Color(0x1AD63A3A), RoundedCornerShape(9.dp)).clickable { viewModel.setQty(l.product.id, 0.0) },
                                    contentAlignment = Alignment.Center,
                                ) { Text("✕", color = Danger, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp) }
                            }
                            // The owner's rule (2026-08-10): a service gives nothing away; a carwash
                            // goes to 5% and only with a reason. See core/money/Allowance.kt.
                            val discountDisabled = l.discountPolicy == "none"
                            if (l.expanded) Column(
                                Modifier.fillMaxWidth().padding(start = 11.dp, end = 11.dp, bottom = 9.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    StepBtn("−") { viewModel.setQty(l.product.id, l.qty - 1) }
                                    Text(l.qty.toInt().toString(), Modifier.width(30.dp), fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextPrimary, maxLines = 1, textAlign = TextAlign.Center)
                                    StepBtn("+") { viewModel.setQty(l.product.id, l.qty + 1) }
                                    Box(Modifier.width(1.dp).height(24.dp).background(Color(0x1F101A24)))
                                    Box(Modifier.alpha(if (discountDisabled) 0.5f else 1f)) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            ModeToggle(l.discountMode, enabled = !discountDisabled) { viewModel.setLineDiscountMode(l.product.id, it) }
                                            if (l.discountMode == DiscountMode.PCT) {
                                                val presets = if (l.discountPolicy == "carwash") listOf(0, 5) else listOf(0, 5, 10, 15, 20)
                                                presets.forEach { d ->
                                                    val on = l.discountPct == d
                                                    Box(
                                                        Modifier.height(34.dp).background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(9.dp)).border(1.dp, if (on) AccentLine else Color(0x17101A24), RoundedCornerShape(9.dp))
                                                            .clickable(enabled = !discountDisabled) { viewModel.setDiscount(l.product.id, d) }.padding(horizontal = 10.dp),
                                                        contentAlignment = Alignment.Center,
                                                    ) { Text(if (d == 0) "0%" else "$d%", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = if (on) Accent else TextSecondary) }
                                                }
                                            } else {
                                                FilledInput(
                                                    value = l.discountAmtText, onValueChange = { if (!discountDisabled) viewModel.setLineDiscountAmt(l.product.id, it) },
                                                    placeholder = "0.00", modifier = Modifier.width(120.dp), height = 34.dp, radius = 9.dp, bg = CardBg, fontSize = 13.sp,
                                                )
                                                Text("off", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp)
                                            }
                                            Spacer(Modifier.weight(1f))
                                        }
                                    }
                                }
                                if (discountDisabled) {
                                    Text(
                                        "This service is not discounted — ask the owner",
                                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted,
                                    )
                                } else if (l.discountPolicy == "carwash") {
                                    Text(
                                        "Up to ${formatMUR(lineAllowanceCents(l.allowanceInput, l.carwashPct))} may be discounted on this line.",
                                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted,
                                    )
                                }
                            }
                        }
                    }
                    if (s.cart.isEmpty()) item(key = "empty") {
                        Text("Tap products to build the sale.", color = TextMuted, fontSize = 13.sp, modifier = Modifier.padding(vertical = 20.dp))
                    }
                }
                Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
                Column(Modifier.fillMaxWidth().padding(horizontal = 17.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    // Quoting gross: the subtotal is the lines at shelf price — summed from the very
                    // rows listed above, so the two can't drift — and VAT below reads "of which" so
                    // it isn't mistaken for a second charge.
                    TotalRow("Subtotal", formatMUR(if (s.pricesInclVat) s.grossSubtotalCents else s.preBasketSubtotalCents), TextSecondary)
                    // A shop with several companies discounts each company's bill on its own (owner
                    // rule): pick the bill, and the row below edits that bill's discount.
                    if (s.several && s.tillBills.isNotEmpty()) {
                        CompanyBillChips(s, onPick = viewModel::setDiscFocus)
                    }
                    // basket discount — % or Rs off the whole sale, saved as explicit discount lines
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Discount", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp)
                        ModeToggle(s.discMode, h = 30.dp) { viewModel.setBasketMode(it) }
                        FilledInput(
                            value = s.discText, onValueChange = viewModel::setBasketText,
                            placeholder = if (s.discMode == DiscountMode.PCT) "0" else "0.00",
                            modifier = Modifier.width(96.dp), height = 30.dp, radius = 8.dp, bg = Inset, fontSize = 13.sp,
                        )
                        Spacer(Modifier.weight(1f))
                        // On a gross screen, show what actually came off the bill (Subtotal − TOTAL),
                        // not the net discount line — otherwise the three rows don't add up.
                        val shownDisc = if (s.pricesInclVat) s.discAppliedGrossCents else s.discAppliedCents
                        if (shownDisc > 0) Text("−" + formatMUR(shownDisc), color = Success, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp)
                    }
                    // The database is the authority (app.assert_discount_allowed) — this mirrors
                    // it so the ticket clamps and explains before Record payment even opens the
                    // pad, and before a sale that would fail the guard is ever queued offline.
                    if (s.allowance.actualCents > 0) {
                        Text(
                            "Up to ${formatMUR(s.allowance.ceilingCents)} may be discounted on this bill.",
                            fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted,
                        )
                    }
                    if (s.allowance.reasonRequired) {
                        FilledInput(
                            value = s.discReason, onValueChange = viewModel::setDiscountReason,
                            placeholder = "Why — e.g. regular customer, repeat wash",
                            modifier = Modifier.fillMaxWidth(), height = 36.dp, radius = 9.dp, bg = Inset, fontSize = 12.5.sp,
                        )
                    }
                    s.discountBlockReason?.let {
                        Text(it, color = Danger, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.sp)
                        // The disabled Record payment button below explains the ceiling; this is
                        // the way out of it — an owner's PIN, checked server-side, without
                        // signing the cashier out or anyone becoming an owner.
                        if (s.blockAllowance.overCeiling) {
                            Text(
                                "Ask the owner →", color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp,
                                modifier = Modifier.clickable { viewModel.askOwner() },
                            )
                        }
                    }
                    TotalRow(if (s.pricesInclVat) "of which VAT 15%" else "VAT 15%", formatMUR(s.totals.vatCents), TextSecondary)
                    TotalRow("TOTAL", formatMUR(s.totals.totalCents), TextPrimary, big = true)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Bottom) {
                        Text("BALANCE DUE", color = Warning, fontSize = 12.5.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                        Text(formatMUR(s.totals.totalCents), color = Warning, fontFamily = Condensed, fontSize = 30.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp)
                    }
                    s.error?.takeUnless { s.padOpen }?.let { Text(it, color = Danger, fontSize = 12.sp) }
                    val payReady = s.cart.isNotEmpty() && s.discountBlockReason == null
                    Box(
                        Modifier.fillMaxWidth().height(56.dp)
                            .background(if (payReady) Accent else InsetAlt, RoundedCornerShape(14.dp))
                            .clickable(enabled = payReady) { viewModel.openPad() },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("Record payment", color = if (payReady) AccentInk else TextMuted, fontSize = 16.5.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }

    if (s.padOpen) PaymentPad(s, viewModel)
    // Both are asked FROM the pad, and the pad is a full-screen Dialog of its own. Hosting
    // them here as siblings left their window stacking to chance; nesting them inside the
    // pad's own content (below) makes "on top of the pad" the only possible outcome. They
    // stay here too for the ticket-panel route, which reaches them with no pad open.
    if (!s.padOpen && s.reasonDialogOpen) DiscountReasonDialog(s, viewModel)
    if (!s.padOpen && s.pointsPickerOpen) PointsPickerDialog(s, viewModel)
    if (s.adhocOpen) { if (TYRE_TILL) TyreCustomLineDialog(s, viewModel) else AdhocDialog(viewModel, s.pricesInclVat, s.companies) }
    s.oversell?.let { o ->
        val oh = s.onHand[o.product.id] ?: 0
        Dialog(onDismissRequest = viewModel::dismissOversell) {
            Column(
                Modifier.widthIn(max = 460.dp).fillMaxWidth(0.94f).background(CardBg, RoundedCornerShape(16.dp)).border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text("Selling into negative stock", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, color = TextPrimary)
                val opening = when {
                    oh > 0 -> "only $oh on hand"
                    oh == 0 -> "no stock on hand"
                    else -> "no stock on hand (already at $oh)"
                }
                Text(
                    "${o.product.name} has $opening. Selling ${o.targetQty.toInt()} will leave stock at ${oh - o.targetQty.toInt()}. Do you wish to continue?",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.5.sp, lineHeight = 19.sp, color = TextSecondary,
                )
                Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    Box(
                        Modifier.weight(1f).height(52.dp).border(1.dp, Hairline, RoundedCornerShape(13.dp)).clickable { viewModel.dismissOversell() },
                        contentAlignment = Alignment.Center,
                    ) { Text("Cancel", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
                    Box(
                        Modifier.weight(1.4f).height(52.dp).background(Warning, RoundedCornerShape(13.dp)).clickable { viewModel.confirmOversell() },
                        contentAlignment = Alignment.Center,
                    ) { Text("Sell anyway", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Color.White) }
                }
            }
        }
    }
    s.done?.takeUnless { TYRE_TILL }?.let {
        SaleDone(
            result = it, receipt = s.receipt, moreReceipts = s.moreReceipts,
            // The slip already knows how it was settled — "Split" for an allocation across
            // methods, where s.method only holds whichever row the numpad last touched.
            methodLabel = s.receipt?.payLabel ?: s.method.label,
            customerLabel = s.customerText.trim().ifBlank { "Walk-in" },
            canVoid = viewModel.canManage,
            onPrint = viewModel::reprint, onVoid = viewModel::voidCompletedSale,
            onNewSale = viewModel::startNextSale, onDone = viewModel::backToList,
        )
    }
    s.paymentAction?.let { p ->
        PaymentActionDialog(p, s.paidToday.mapNotNull { it.reversesPaymentId }.toSet(), viewModel)
    }
    if (s.historyOpen) HistoryDialog(s, viewModel)
    if (s.heldOpen) HeldSalesDialog(s, viewModel)
    if (s.overrideOpen) {
        OwnerOverrideDialog(
            docLabel = "sale",
            requestedCents = s.allowance.actualCents,
            owners = s.overrideOwners, ownersError = s.overrideOwnersError, ownerId = s.overrideOwnerId,
            pin = s.overridePin, reason = s.overrideReason, amountText = s.overrideAmountText,
            busy = s.overrideBusy, error = s.overrideError, done = s.overrideDone,
            onPickOwner = viewModel::pickOverrideOwner, onPinChange = viewModel::setOverridePin,
            onReasonChange = viewModel::setOverrideReason, onAmountChange = viewModel::setOverrideAmountText,
            onDismiss = viewModel::closeOverrideDialog, onSubmit = viewModel::submitOverride,
        )
    }
    s.viewDoc?.let { doc ->
        // The tyre centre can also send this past invoice from the tablet's WhatsApp (deviceShare).
        var sharing by remember(doc) { mutableStateOf(false) }
        var emailing by remember(doc) { mutableStateOf(false) }
        val shareTarget = s.viewShare.takeIf { s.deviceShare }
        ViewReceiptDialog(doc, documentId = s.viewDocId, onPrint = viewModel::printViewDoc, onClose = viewModel::closeViewDoc, onShare = shareTarget?.let { { sharing = true } }, onEmail = shareTarget?.let { { emailing = true } })
        if (sharing && shareTarget != null) DeviceShareDialog(s, viewModel, shareTarget, onClose = { sharing = false })
        if (emailing && shareTarget != null) EmailInvoiceDialog(s, viewModel, shareTarget, onClose = { emailing = false })
    }
    s.notice?.let { Notice(it, onGone = viewModel::clearNotice) }
}

@Composable
private fun StepBtn(t: String, onClick: () -> Unit) =
    Box(Modifier.size(40.dp).background(InsetAlt, RoundedCornerShape(10.dp)).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Text(t, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 18.sp, color = TextPrimary)
    }

/** Mini % / Rs switch used by both the line editor and the basket discount row. */
@Composable
private fun ModeToggle(mode: DiscountMode, h: Dp = 34.dp, enabled: Boolean = true, onPick: (DiscountMode) -> Unit) {
    Row(Modifier.height(h).background(InsetAlt, RoundedCornerShape(9.dp)).border(1.dp, Color(0x17101A24), RoundedCornerShape(9.dp))) {
        listOf(DiscountMode.PCT to "%", DiscountMode.AMT to "Rs").forEach { (m, label) ->
            val on = mode == m
            Box(
                Modifier.fillMaxHeight().background(if (on) AccentSoft else Color.Transparent, RoundedCornerShape(9.dp)).clickable(enabled = enabled) { onPick(m) }.padding(horizontal = 10.dp),
                contentAlignment = Alignment.Center,
            ) { Text(label, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, color = if (on) Accent else TextSecondary) }
        }
    }
}

/**
 * Handoff product tile: name · stock line · price, with a round top-right badge.
 * Badge shows the in-cart count (accent) once tapped — but flips to the red
 * shortfall (e.g. "−3") the moment the cart would oversell, so ringing up an
 * out-of-stock item is never quietly blue. Untapped: the true on-hand when low
 * (warning), red at zero or below (negatives shown as-is, matching the Stock tab).
 */
@Composable
private fun ProductTile(p: mu.carfection.pos.core.database.ProductEntity, inCartQty: Int?, onHand: Int?, inclVat: Boolean, onAdd: () -> Unit) {
    Box(Modifier.background(Tile, RoundedCornerShape(13.dp)).border(1.dp, Hairline, RoundedCornerShape(13.dp)).clickable(onClick = onAdd)) {
        // 112dp fits the worst case — a 2-line name + stock line + price (with their
        // natural line heights) — without clipping; the Spacer absorbs the slack on
        // 1-line names so those tiles read the same as before.
        Column(Modifier.fillMaxWidth().height(112.dp).padding(horizontal = 13.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Top) {
                // Reference photo — so a similarly-named part can be told apart at a glance.
                // In-flow, not overlaid, so it only ever costs space on the products that have one.
                p.photoUrl?.let { url ->
                    coil.compose.AsyncImage(
                        model = url, contentDescription = null, contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                        modifier = Modifier.size(26.dp).clip(RoundedCornerShape(7.dp)),
                    )
                }
                Column(Modifier.padding(end = 20.dp).weight(1f)) {
                    Text(
                        p.name, color = TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 17.5.sp,
                        maxLines = 2, overflow = TextOverflow.Ellipsis,
                    )
                    // Brand · tyre size, the same line the web's pickers show (attrLabel).
                    val attr = p.attrLabel
                    if (attr.isNotEmpty()) Text(attr, color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            Spacer(Modifier.weight(1f))
            val oh = (onHand ?: 0).coerceAtLeast(0) // oversold rows read as empty, not "-1"
            val lowAt = p.effectiveLowStock // per-product threshold: blank = 10, capped at 20
            val (meta, metaC) = when {
                !p.isStocked -> (if (p.kind == "service") "Service" else "—") to TextMuted
                oh == 0 -> "Out of stock" to Danger
                oh < lowAt -> "Stock $oh · low" to Warning
                else -> "Stock $oh" to TextMuted
            }
            Text(meta, color = metaC, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, maxLines = 1)
            // Shelf price when the shop quotes gross — the stored figure stays net.
            Text(formatMUR(shelfCents(p.sellingPriceCents, p.vatRatePct, inclVat, p.priceInclusive)), color = TextSecondary, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, maxLines = 1)
        }
        val ohRaw = onHand ?: 0
        val short = if (p.isStocked && inCartQty != null) ohRaw - inCartQty else 0
        val badge: Pair<String, Color>? = when {
            inCartQty != null && inCartQty > 0 && short < 0 -> "−${-short}" to Danger
            inCartQty != null && inCartQty > 0 -> inCartQty.toString() to Accent
            p.isStocked && ohRaw < 0 -> "−${-ohRaw}" to Danger
            p.isStocked && ohRaw == 0 -> "0" to Danger
            p.isStocked && ohRaw < p.effectiveLowStock -> ohRaw.toString() to Warning
            else -> null
        }
        badge?.let { (txt, bg) ->
            Box(
                Modifier.align(Alignment.TopEnd).padding(top = 9.dp, end = 9.dp)
                    .defaultMinSize(minWidth = 23.dp).height(23.dp)
                    .background(bg, RoundedCornerShape(12.dp)).padding(horizontal = 6.dp),
                contentAlignment = Alignment.Center,
            ) { Text(txt, color = AccentInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.5.sp) }
        }
    }
}

/** Dashed rounded outline (Compose has no dashed border modifier). */
private fun Modifier.dashedBorder(color: Color, radius: Dp, stroke: Dp = 1.5.dp) = this.drawBehind {
    val sw = stroke.toPx(); val r = radius.toPx()
    drawRoundRect(
        color = color, topLeft = Offset(sw / 2, sw / 2), size = Size(size.width - sw, size.height - sw),
        cornerRadius = CornerRadius(r, r), style = Stroke(width = sw, pathEffect = PathEffect.dashPathEffect(floatArrayOf(sw * 5, sw * 4))),
    )
}

/** Type a one-off line: description + VAT-exclusive unit price (saves with product_id = null). */
@Composable
private fun AdhocDialog(vm: CounterViewModel, inclVat: Boolean, companies: List<mu.carfection.pos.core.network.CompanyDto>) {
    var name by remember { mutableStateOf("") }
    var price by remember { mutableStateOf("") }
    // "Billed by", on a shop with several companies only (draws nothing on one).
    var companyId by remember { mutableStateOf(mu.carfection.pos.feature.quote.typedLineStartCompany(companies)) }
    // Which side of VAT the typed price is on; starts on the shop's convention, and the choice only
    // exists for a company that charges VAT.
    var priceInclVat by remember { mutableStateOf(inclVat) }
    val vatApplies = mu.carfection.pos.feature.quote.typedLineChargesVat(companies, companyId)
    val cents = parseMoneyToCents(price)
    val ok = name.isNotBlank() && cents != null && cents > 0
    Dialog(onDismissRequest = vm::closeAdhoc) {
        Column(
            Modifier.widthIn(max = 440.dp).fillMaxWidth(0.94f).background(CardBg, RoundedCornerShape(16.dp)).border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Ad-hoc line", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, color = TextPrimary)
            Text("A one-off service or product, priced by hand.", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextSecondary)
            Text("DESCRIPTION", color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.4.sp)
            FilledInput(value = name, onValueChange = { name = it }, placeholder = "e.g. Headlight restoration", modifier = Modifier.fillMaxWidth(), bg = Inset)
            val inclusive = if (vatApplies) priceInclVat else inclVat
            Text(if (inclusive) "UNIT PRICE (Rs, incl. VAT)" else "UNIT PRICE (Rs, excl. VAT)", color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.4.sp)
            FilledInput(value = price, onValueChange = { p -> price = p.filter { it.isDigit() || it == '.' } }, placeholder = "0.00", modifier = Modifier.fillMaxWidth(), bg = Inset)
            if (vatApplies) mu.carfection.pos.ui.PriceIncludesVatChoice(priceInclVat, onChange = { priceInclVat = it })
            mu.carfection.pos.ui.CompanyPicker(companies, companyId, onSelect = { companyId = it })
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(
                    Modifier.weight(1f).height(52.dp).border(1.dp, Hairline, RoundedCornerShape(13.dp)).clickable { vm.closeAdhoc() },
                    contentAlignment = Alignment.Center,
                ) { Text("Cancel", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
                Box(
                    Modifier.weight(1.4f).height(52.dp).background(if (ok) Accent else InsetAlt, RoundedCornerShape(13.dp)).clickable(enabled = ok) { vm.addAdhoc(name, cents ?: 0, companyId, if (vatApplies) priceInclVat else null) },
                    contentAlignment = Alignment.Center,
                ) { Text("Add line", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = if (ok) AccentInk else TextMuted) }
            }
        }
    }
}

/**
 * Why was this discounted — asked from the pad, where the refusal is.
 *
 * The rule (2026-08-10) is that a carwash may go to 5% and only with a reason; the
 * database refuses at issue_document without one. The ticket panel asks inline, but
 * once the pay pad is open that panel is behind it, so a cashier who reached the
 * refusal here had to abandon the sale to answer it. Now the refusal opens this.
 *
 * Edits land straight on the shared state, so whatever is typed here is the same
 * value the ticket panel shows and the same one save_draft sends as discount_reason.
 */
@Composable
private fun DiscountReasonDialog(s: CounterUiState, vm: CounterViewModel) {
    val ok = s.discReason.isNotBlank()
    Dialog(onDismissRequest = vm::closeReasonDialog) {
        Column(
            Modifier.widthIn(max = 460.dp).fillMaxWidth(0.94f).background(CardBg, RoundedCornerShape(16.dp))
                .border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Why the discount?", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, color = TextPrimary)
            Text(
                "A carwash may be discounted up to 5%, and only with a reason. It is kept with the sale.",
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextSecondary,
            )
            Text("REASON", color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.4.sp)
            FilledInput(
                value = s.discReason, onValueChange = vm::setDiscountReason,
                placeholder = "e.g. regular customer, repeat wash",
                modifier = Modifier.fillMaxWidth(), bg = Inset,
            )
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(
                    Modifier.weight(1f).height(52.dp).border(1.dp, Hairline, RoundedCornerShape(13.dp)).clickable { vm.closeReasonDialog() },
                    contentAlignment = Alignment.Center,
                ) { Text("Cancel", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
                Box(
                    Modifier.weight(1.4f).height(52.dp).background(if (ok) Accent else InsetAlt, RoundedCornerShape(13.dp))
                        .clickable(enabled = ok) { vm.closeReasonDialog() },
                    contentAlignment = Alignment.Center,
                ) { Text("Save reason", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = if (ok) AccentInk else TextMuted) }
            }
        }
    }
}

/**
 * How many points to put against this bill.
 *
 * Opens on the full amount available, so spending the lot stays one tap — but it is a
 * choice now, not an assumption. A customer with Rs 284 saved and a Rs 40 wash in front
 * of them rarely wants the whole balance gone.
 *
 * The cap is min(what is owed, what the balance is worth): points can never overpay a
 * bill, and never promise more than the customer holds. spend_points re-checks both
 * server-side and refuses with its own message if the balance moved meanwhile.
 */
@Composable
private fun PointsPickerDialog(s: CounterUiState, vm: CounterViewModel) {
    val typed = parseMoneyToCents(s.pointsPickerText) ?: 0L
    val chosen = typed.coerceIn(0, s.pointsCapCents)
    val ok = chosen > 0
    val remaining = (s.dueCents - chosen).coerceAtLeast(0)
    Dialog(onDismissRequest = vm::closePointsPicker) {
        Column(
            Modifier.widthIn(max = 460.dp).fillMaxWidth(0.94f).background(CardBg, RoundedCornerShape(16.dp))
                .border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("How many points?", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp, color = TextPrimary)
            Text(
                "${s.pointsCustomerLabel} has ${s.pointsBalance} pts, worth ${formatMUR(s.pointsWorthCents)}. " +
                    "Up to ${formatMUR(s.pointsCapCents)} can go against this bill.",
                fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp, color = TextSecondary, lineHeight = 17.sp,
            )
            Text("AMOUNT (Rs)", color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.4.sp)
            FilledInput(
                value = s.pointsPickerText, onValueChange = vm::setPointsPickerText,
                placeholder = "0.00", modifier = Modifier.fillMaxWidth(), bg = Inset,
            )
            // The whole point of the picker: what comes off, and what is still to pay.
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth()) {
                    Text("Points off this bill", color = TextSecondary, fontFamily = Barlow, fontSize = 13.sp)
                    Spacer(Modifier.weight(1f))
                    Text("−" + formatMUR(chosen), color = Success, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                }
                Row(Modifier.fillMaxWidth()) {
                    Text("Left to pay", color = TextSecondary, fontFamily = Barlow, fontSize = 13.sp)
                    Spacer(Modifier.weight(1f))
                    Text(formatMUR(remaining), color = TextPrimary, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                }
                if (typed > s.pointsCapCents) {
                    Text(
                        "Only ${formatMUR(s.pointsCapCents)} can be used here — the rest stays on their balance.",
                        color = Warning, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.5.sp,
                    )
                }
            }
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(
                    Modifier.weight(1f).height(52.dp).border(1.dp, Hairline, RoundedCornerShape(13.dp)).clickable { vm.closePointsPicker() },
                    contentAlignment = Alignment.Center,
                ) { Text("Cancel", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
                Box(
                    Modifier.weight(1f).height(52.dp).border(1.dp, AccentLine, RoundedCornerShape(13.dp))
                        .clickable { vm.setPointsPickerText(centsToPlainText(s.pointsCapCents)) },
                    contentAlignment = Alignment.Center,
                ) { Text("Use all", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = Accent) }
                Box(
                    Modifier.weight(1.4f).height(52.dp).background(if (ok) Accent else InsetAlt, RoundedCornerShape(13.dp))
                        .clickable(enabled = ok) { vm.applyChosenPoints() },
                    contentAlignment = Alignment.Center,
                ) { Text("Apply", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = if (ok) AccentInk else TextMuted) }
            }
        }
    }
}

// ─── Collect list: TO COLLECT (outstanding invoices) + PAID TODAY ─────────────
@Composable
private fun CollectList(s: CounterUiState, vm: CounterViewModel, onGoQuotes: () -> Unit, onGoJobs: () -> Unit) {
    Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        // left: new walk-in + TO COLLECT
        Column(
            Modifier.weight(1.15f).fillMaxHeight().background(CardBg, RoundedCornerShape(16.dp))
                .border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(12.dp),
        ) {
            Box(
                Modifier.fillMaxWidth().height(58.dp)
                    .background(AccentSoft, RoundedCornerShape(14.dp))
                    .border(1.5.dp, AccentLine, RoundedCornerShape(14.dp))
                    .clickable { vm.startWalkIn() },
                contentAlignment = Alignment.Center,
            ) { Text("＋  New counter sale — walk-in", color = Accent, fontSize = 15.sp, fontWeight = FontWeight.Bold) }
            // Money taken on this tablet that the books have not seen. Above TO COLLECT
            // because it is more urgent than anything on that list — and because this is
            // the screen staff are on at closing time.
            if (s.heldSales.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                HeldSalesStrip(s, vm)
            }
            Spacer(Modifier.height(12.dp))
            Text("TO COLLECT", color = TextMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.6.sp)
            Spacer(Modifier.height(8.dp))
            if (s.bills.isEmpty()) {
                Text(if (s.listBusy) "Loading…" else "Nothing awaiting payment.", color = TextMuted, fontSize = 13.sp, modifier = Modifier.padding(vertical = 18.dp))
            } else LazyColumn(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                items(s.bills, key = { it.id }) { b ->
                    // HALF_UP via rupeesToCents, not truncation — a Rs .13 balance must not
                    // read as .12 a cent below what the pad actually collects (audit #12).
                    // A split visit's open bill owes its bills' figure, each quote's discount off.
                    val remaining = s.splitDue[b.id]
                        ?: (mu.carfection.pos.core.money.rupeesToCents(b.totalIncl) - mu.carfection.pos.core.money.rupeesToCents(b.amountPaid))
                    val partly = b.status == "partly_paid"
                    // A draft has no number yet (it is issued as the payment is taken), so the
                    // bare word "Invoice" read like something had gone missing. Say what the
                    // row is — an OPEN bill, and which quote it was raised from.
                    val isDraft = b.status == "draft" && b.number == null
                    val billLabel = when {
                        b.number != null -> b.number
                        isDraft -> b.sourceDocumentId?.let { s.quoteNumbers[it] }
                            ?.let { "OPEN BILL · from quote $it" }
                            ?: "OPEN BILL · not yet issued"
                        else -> "Invoice"
                    }
                    Row(
                        Modifier.fillMaxWidth().background(Tile, RoundedCornerShape(12.dp))
                            .border(1.dp, Hairline, RoundedCornerShape(12.dp))
                            .clickable { vm.collectOn(b) }.padding(horizontal = 13.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(billLabel, color = if (isDraft) Accent else TextMuted, fontFamily = Mono, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold)
                            Text(b.customers?.name ?: "—", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            // Provenance chips — tappable, so a cashier who asks "what did they
                            // sign?" or "where's the car?" lands on the answer instead of guessing.
                            // Issued invoices carry their source quote too, not just open bills.
                            val quoteNo = b.sourceDocumentId?.let { s.quoteNumbers[it] }
                            if (quoteNo != null || b.jobId != null) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    if (quoteNo != null) {
                                        Text("quote $quoteNo", color = Accent, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.sp,
                                            modifier = Modifier
                                                .background(AccentSoft, RoundedCornerShape(7.dp))
                                                .clickable { vm.openBillQuote(b.sourceDocumentId!!); onGoQuotes() }
                                                .padding(horizontal = 7.dp, vertical = 2.dp))
                                    }
                                    if (b.jobId != null) {
                                        // The board's own short reference, so the chip and the
                                        // work-order card name the same thing (JOB-D4B3).
                                        val jobRef = "JOB-" + b.jobId!!.take(4).uppercase()
                                        val jobState = when (b.jobs?.status) {
                                            "ready" -> "car ready"
                                            "delivered" -> "delivered"
                                            "in_progress" -> "in progress"
                                            "paused" -> "paused"
                                            "scheduled" -> "scheduled"
                                            else -> "on the board"
                                        }
                                        Text("$jobRef · $jobState", color = Accent, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 11.sp,
                                            modifier = Modifier
                                                .background(AccentSoft, RoundedCornerShape(7.dp))
                                                .clickable { vm.openBillJob(b.jobId!!); onGoJobs() }
                                                .padding(horizontal = 7.dp, vertical = 2.dp))
                                    }
                                }
                            }
                            // The deposit agreed at signing, when there is one and money is still
                            // owed — the cashier taps the row and the pad opens dialled in. Read
                            // from the source quote in the same batched lookup as its number.
                            val agreedDeposit = b.sourceDocumentId?.let { s.quoteDeposits[it] } ?: 0L
                            if (agreedDeposit > 0 && remaining > 0) {
                                Text(
                                    "${formatMUR(agreedDeposit)} deposit agreed",
                                    color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp,
                                )
                            }
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(formatMUR(remaining), color = TextPrimary, fontFamily = Mono, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            Box(Modifier.background(if (partly) AccentSoft else InsetAlt, RoundedCornerShape(9.dp)).padding(horizontal = 8.dp, vertical = 2.dp)) {
                                Text(if (partly) "PART-PAID" else "UNPAID", color = if (partly) Accent else TextSecondary, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp)
                            }
                        }
                    }
                }
            }
        }
        // right: PAID TODAY
        Column(
            Modifier.weight(0.85f).fillMaxHeight().background(CardBg, RoundedCornerShape(16.dp))
                .border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(12.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("PAID TODAY", color = TextMuted, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.6.sp, modifier = Modifier.weight(1f))
                Text(
                    "Scan / history →", color = Accent, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp,
                    modifier = Modifier.clickable { vm.openHistory() }.padding(horizontal = 4.dp, vertical = 2.dp),
                )
            }
            Spacer(Modifier.height(8.dp))
            if (s.paidToday.isEmpty()) {
                Text("No payments yet today.", color = TextMuted, fontSize = 13.sp, modifier = Modifier.padding(vertical = 18.dp))
            } else LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                // Reversed pairs are collapsed away upstream (loadLists) — every
                // row here is money that actually stands.
                items(s.paidToday) { p ->
                    Row(
                        // Any cashier can open this now — the sheet offers only a method
                        // change to a non-manager; reverse / refund stay owner/manager.
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp))
                            .clickable { vm.openPaymentAction(p) }
                            .padding(vertical = 6.dp, horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Default.Check, null, tint = Success, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(p.documents?.number ?: "—", color = TextMuted, fontFamily = Mono, fontSize = 11.sp)
                        Spacer(Modifier.width(8.dp))
                        Text(p.documents?.customers?.name ?: "—", color = TextSecondary, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text(formatMUR(mu.carfection.pos.core.money.rupeesToCents(p.amount)), color = TextPrimary, fontFamily = Mono, fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

@Composable
private fun Chip(text: String, color: Color, onClick: () -> Unit) {
    Box(
        Modifier
            .background(InsetAlt, RoundedCornerShape(19.dp))
            .border(1.dp, Hairline, RoundedCornerShape(19.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 8.dp),
    ) { Text(text, color = color, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
}

@Composable
private fun Stepper(qty: Int, onMinus: () -> Unit, onPlus: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.size(28.dp).background(InsetAlt, RoundedCornerShape(7.dp)).clickable(onClick = onMinus), contentAlignment = Alignment.Center) {
            Icon(Icons.Default.Remove, null, tint = TextPrimary, modifier = Modifier.size(14.dp))
        }
        Text(qty.toString(), color = TextPrimary, fontFamily = Mono, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(22.dp), textAlign = TextAlign.Center)
        Box(Modifier.size(28.dp).background(InsetAlt, RoundedCornerShape(7.dp)).clickable(onClick = onPlus), contentAlignment = Alignment.Center) {
            Icon(Icons.Default.Add, null, tint = TextPrimary, modifier = Modifier.size(14.dp))
        }
    }
}

@Composable
private fun TotalRow(label: String, value: String, color: Color, big: Boolean = false) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = color, fontSize = if (big) 15.sp else 13.sp, fontWeight = if (big) FontWeight.Bold else FontWeight.Medium)
        Spacer(Modifier.weight(1f))
        Text(
            value,
            color = if (big) TextPrimary else color,
            fontFamily = if (big) Condensed else Mono,
            fontSize = if (big) 24.sp else 13.sp,
            fontWeight = FontWeight.Bold,
        )
    }
}

// ─── The fast payment pad (light "Record payment" modal, per handoff) ─────────
// Opens pre-filled: Cash + exact amount (tender mirrors the total → change 0 and
// already valid). Exact cash = 2 taps. Cash w/ change = 3 (chip → Record).

/**
 * The full-screen payment step — the owner's Cashmag "Payment" screen, rebuilt: the bill
 * on the left, the big means-of-payment tiles in the middle, and the total/balance plus
 * the selected method's entry detail on the right. Every behaviour of the old popup pad is
 * carried over (tender/change + numpad, part payments, on-account credit, card/Juice/bank
 * references, the internal note, the till gate, and the owner's void-invoice path).
 */
@Composable
private fun PaymentPad(s: CounterUiState, vm: CounterViewModel) {
    // The dialog's window runs under the navigation bar, but the insets it reports there are
    // zero, so navigationBarsPadding() inside it did nothing and the bottom of all three cards
    // ("Total incl. tax", the Record button, "Void this invoice") sat behind the gesture bar
    // (2026-11-28). The activity's own inset is right — read it here and pad by it.
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    Dialog(onDismissRequest = vm::closePad, properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false)) {
        Box(Modifier.fillMaxSize().background(ScreenBg)) {
            // Extra bottom gap so the three cards' rounded corners clear the screen edge / gesture bar.
            Column(Modifier.fillMaxSize().padding(bottom = navBottom).padding(start = 16.dp, top = 14.dp, end = 16.dp, bottom = 26.dp)) {
                // top bar — bill identity + back
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(
                        Modifier.height(42.dp).background(CardBg, RoundedCornerShape(12.dp)).border(1.dp, Hairline, RoundedCornerShape(12.dp))
                            .clickable(onClick = vm::closePad).padding(horizontal = 16.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("←  Back", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp) }
                    Text("PAYMENT", color = TextPrimary, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 24.sp, letterSpacing = 1.5.sp)
                    s.collect?.let {
                        Text("${it.number ?: "Invoice"} · ${it.customers?.name ?: "—"}", color = TextMuted, fontFamily = Mono, fontSize = 14.sp)
                    } ?: Text("Counter sale", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                    Spacer(Modifier.weight(1f))
                    // Split bill toggle — allocate the total across several methods.
                    Row(
                        Modifier.height(42.dp)
                            .background(if (s.splitMode) Accent else CardBg, RoundedCornerShape(21.dp))
                            .border(1.dp, if (s.splitMode) Accent else AccentLine, RoundedCornerShape(21.dp))
                            .clickable { vm.toggleSplit() }.padding(horizontal = 18.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text("⑃", color = if (s.splitMode) AccentInk else Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        Text(if (s.splitMode) "Split bill · on" else "Split bill", color = if (s.splitMode) AccentInk else Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                }
                Spacer(Modifier.height(12.dp))

                Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    // ── left: the bill ───────────────────────────────────────────────
                    val vehicle = s.collect?.vehicles
                    Column(
                        Modifier.weight(1.35f).fillMaxHeight()
                            .background(CardBg, RoundedCornerShape(16.dp)).border(1.dp, Hairline, RoundedCornerShape(16.dp))
                            .padding(22.dp),
                    ) {
                        // Studio identity + emblem (Cashmag prints the shop's name/address/logo atop the bill).
                        Row(verticalAlignment = Alignment.Top) {
                            Column(Modifier.weight(1f).padding(end = 10.dp)) {
                                Text(s.bizName.ifBlank { Brand.WORDMARK }.uppercase(), color = TextPrimary, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 25.sp, letterSpacing = 0.5.sp, lineHeight = 27.sp)
                                s.bizAddress?.takeIf { it.isNotBlank() }?.let {
                                    Text(it, color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                                }
                            }
                            // Brand emblem — gold line-art on its black tile, as the asset is designed
                            // (mirrors the app header; a bare gold mark washes out on the white card).
                            Box(
                                Modifier.size(58.dp).background(Color(0xFF0B0D0F), RoundedCornerShape(14.dp)),
                                contentAlignment = Alignment.Center,
                            ) {
                                Image(
                                    painterResource(Brand.logo),
                                    contentDescription = null,
                                    modifier = Modifier.size(52.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                        // Bill reference + when it was rung, then the item count — the Cashmag panel.
                        // A discount line isn't an "item", so the count is the real product/service lines.
                        val itemCount = if (s.collect != null) s.collectLines.count { rupeesToCents(it.lineTotalExcl) + rupeesToCents(it.lineVat) >= 0 }
                            else s.cart.sumOf { if (it.qty % 1.0 == 0.0) it.qty.toInt() else 1 }
                        // A collect's lines arrive a beat after the pad opens — don't guess a count until then.
                        val showItemCount = s.collect == null || s.collectLines.isNotEmpty()
                        val stamp = remember(s.collect?.id) {
                            val fmt = java.time.format.DateTimeFormatter.ofPattern("dd-MM-yyyy · HH:mm")
                            s.collect?.issuedAt?.let {
                                runCatching { java.time.OffsetDateTime.parse(it).atZoneSameInstant(java.time.ZoneOffset.ofHours(4)).format(fmt) }.getOrNull()
                            } ?: java.time.LocalDateTime.now().format(fmt)
                        }
                        // Say where this bill came from. A quoted bill's prices are the ones the
                        // customer AGREED — "New counter sale" on it made an agreed 1,759.99 look
                        // like a till mistake. An un-numbered draft names its source instead
                        // (the number only exists once it issues on payment).
                        val collected = s.collect
                        val headline = when {
                            collected == null -> "New counter sale"
                            collected.number != null -> collected.number
                            s.collectSourceNumber != null -> "Billing quote ${s.collectSourceNumber}"
                            collected.jobId != null -> "Job bill — issues on payment"
                            else -> "New counter sale"
                        }
                        val fromNote = if (collected?.number != null && s.collectSourceNumber != null)
                            "  ·  from quote ${s.collectSourceNumber}" else ""
                        Text(
                            "$headline$fromNote  ·  $stamp",
                            color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                        )
                        if (showItemCount) Text("$itemCount item${if (itemCount == 1) "" else "s"}", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                        // The deposit agreed at signing, when the bill carries one — the
                        // cashier sees what was promised before typing what is handed over.
                        // Reads the same batched lookup as the TO COLLECT hint: one source.
                        val agreedDeposit = s.collect?.sourceDocumentId?.let { s.quoteDeposits[it] } ?: 0L
                        if (s.collect != null && agreedDeposit > 0) {
                            Text(
                                "${formatMUR(agreedDeposit)} deposit agreed",
                                color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp,
                            )
                        }
                        // Vehicle — for a job/service invoice, WHICH car we worked on.
                        //
                        // Only when the bill IS about one car. On a bill covering three, this
                        // header named the first of them over everybody's lines, which reads as
                        // "all of this was done to the GT86" — so with several cars the plates
                        // move down onto the lines they actually belong to.
                        val billCars = s.collectLines.mapNotNull { it.vehicles?.plate }.distinct()
                        if (billCars.size <= 1 && vehicle != null && (!vehicle.plate.isNullOrBlank() || !vehicle.make.isNullOrBlank() || !vehicle.model.isNullOrBlank())) {
                            Spacer(Modifier.height(12.dp))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                                vehicle.plate?.takeIf { it.isNotBlank() }?.let { plate ->
                                    Box(Modifier.background(Plate, RoundedCornerShape(6.dp)).padding(horizontal = 9.dp, vertical = 3.dp)) {
                                        Text(plate.uppercase(), color = Color(0xFF151208), fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 15.sp, letterSpacing = 1.sp)
                                    }
                                }
                                val desc = listOfNotNull(
                                    vehicle.make?.takeIf { it.isNotBlank() }?.replaceFirstChar { c -> c.uppercase() },
                                    vehicle.model?.takeIf { it.isNotBlank() },
                                ).joinToString(" ")
                                if (desc.isNotBlank()) Text(desc, color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
                        Spacer(Modifier.height(12.dp))
                        // line items: a walk-in cart carries its lines; a collect shows the invoice's REAL
                        // lines — what the client actually took (service/products), fetched when the pad opened.
                        // The tyre centre's walk-in sale billed by two companies shows one card per
                        // bill instead (TyreTill.kt); Carfectionist's TYRE_TILL is false.
                        if (TYRE_TILL && s.collect == null && s.tillBills.size > 1) TyrePayBills(s, Modifier.weight(1f))
                        else Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(11.dp)) {
                            if (s.collect != null) {
                                if (s.collectLines.isNotEmpty()) {
                                    // Every line, discounts included, so what's shown reconciles with the total.
                                    // Grouped by car when the bill covers more than one: the customer
                                    // paying for three cars is owed the answer to "what am I paying for
                                    // each one", and one flat list under a single plate does not give it.
                                    val groups = s.collectLines.groupBy { it.vehicles?.plate }
                                    val order = s.collectLines.mapNotNull { it.vehicles?.plate }.distinct() +
                                        (if (s.collectLines.any { it.vehicles?.plate == null }) listOf(null) else emptyList())
                                    if (billCars.size > 1) {
                                        order.forEach { plate ->
                                            val rows = groups[plate].orEmpty()
                                            if (rows.isEmpty()) return@forEach
                                            val veh = rows.firstNotNullOfOrNull { it.vehicles }
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                                                if (plate != null) {
                                                    Box(Modifier.background(Plate, RoundedCornerShape(6.dp)).padding(horizontal = 9.dp, vertical = 3.dp)) {
                                                        Text(plate.uppercase(), color = Color(0xFF151208), fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 15.sp, letterSpacing = 1.sp)
                                                    }
                                                }
                                                Text(
                                                    veh?.label?.takeIf { it.isNotBlank() } ?: if (plate == null) "Other items" else "Vehicle",
                                                    color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, modifier = Modifier.weight(1f),
                                                )
                                                Text(
                                                    formatMUR(rows.sumOf { rupeesToCents(it.lineTotalExcl) + rupeesToCents(it.lineVat) }),
                                                    color = TextPrimary, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 14.sp,
                                                )
                                            }
                                            rows.forEach { l ->
                                                val incl = rupeesToCents(l.lineTotalExcl) + rupeesToCents(l.lineVat)
                                                BillLine(if (l.qty % 1.0 == 0.0) l.qty.toInt().toString() else l.qty.toString(), l.title, incl)
                                            }
                                        }
                                    } else s.collectLines.forEach { l ->
                                        val incl = rupeesToCents(l.lineTotalExcl) + rupeesToCents(l.lineVat)
                                        BillLine(if (l.qty % 1.0 == 0.0) l.qty.toInt().toString() else l.qty.toString(), l.title, incl)
                                    }
                                } else if (s.collectDetailFailed) {
                                    Box(Modifier.fillMaxWidth().clickable { vm.retryCollectDetail() }) {
                                        Text("Couldn't load items — tap to retry", color = Warning, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                    }
                                } else {
                                    Text("Retrieving items…", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                                }
                                // Service performed — the job's checklist: what the client actually got done.
                                s.collectJob?.checklist?.filter { it.done }?.takeIf { it.isNotEmpty() }?.let { done ->
                                    Spacer(Modifier.height(6.dp))
                                    Text("SERVICE PERFORMED", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.2.sp)
                                    done.forEach { item ->
                                        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            Text("✓", color = Success, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                            Text(item.label, color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp, lineHeight = 16.sp, modifier = Modifier.weight(1f))
                                        }
                                    }
                                }
                            } else {
                                s.cart.forEachIndexed { i, l ->
                                    // rowGrossCents, not the line at full price: this panel used to list
                                    // every line UNDISCOUNTED beside a discounted TOTAL underneath it, so
                                    // the bill the customer reads while paying didn't add up to what they
                                    // were being charged.
                                    BillLine(if (l.qty % 1.0 == 0.0) l.qty.toInt().toString() else l.qty.toString(), l.product.name, s.rowGrossCents(i))
                                }
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
                        Spacer(Modifier.height(12.dp))
                        // The invoice total is what the lines sum to. A collect may already carry a
                        // deposit, so show what's been paid and the balance actually being settled now.
                        val paidAlreadyCents = s.collectBills.sumOf { rupeesToCents(it.amountPaid) }
                        // A split visit's open bill: the draft's own total carries no discount —
                        // its bills will owe the preview's figure, so the total says that too.
                        val invoiceTotalCents = when {
                            s.collect == null -> s.dueCents
                            s.collectSplitDueCents != null -> s.collectSplitDueCents + paidAlreadyCents
                            else -> s.collectBills.sumOf { rupeesToCents(it.totalIncl) }
                        }
                        // One visit, one bill per company: name each, so the customer sees what
                        // the one payment covers.
                        if (s.collectGroup.size > 1) {
                            s.collectGroup.forEach { b ->
                                val co = s.billCompanyId(b)?.let { id -> s.companies.firstOrNull { it.id == id } }
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text("${co?.let(::companyName) ?: "Bill"} · ${b.number ?: "—"}", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                    Spacer(Modifier.weight(1f))
                                    Text(formatMUR(rupeesToCents(b.totalIncl)), color = TextPrimary, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                }
                                Spacer(Modifier.height(6.dp))
                            }
                        }
                        // A BASKET discount belongs on the bill the customer is reading.
                        //
                        // The lines above show rowGrossCents, which carries each line's OWN discount
                        // but not the basket one — that is applied at document level and apportioned
                        // across VAT groups, so it lands on no single line. Without this row a
                        // Rs 880.00 line sat directly above a Rs 836.00 total with nothing to explain
                        // the difference, which is exactly the "the bill doesn't add up to what they
                        // are being charged" failure the line rendering above was already fixed for.
                        // The tyre centre's per-company cards (TyrePayBills) already show each
                        // bill's own discount, VAT included; a second, sale-wide figure here read
                        // as a different discount.
                        val basketOffCents = if (s.collect != null || (TYRE_TILL && s.tillBills.size > 1)) 0L
                            else if (s.pricesInclVat) s.basketAppliedGrossCents else s.basketAppliedCents
                        if (basketOffCents > 0) {
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text("Discount", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                Spacer(Modifier.weight(1f))
                                Text("− ${formatMUR(basketOffCents)}", color = Success, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            }
                            Spacer(Modifier.height(8.dp))
                        }
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("Total incl. tax", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Spacer(Modifier.weight(1f))
                            Text(formatMUR(invoiceTotalCents), color = TextPrimary, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 26.sp)
                        }
                        if (paidAlreadyCents > 0) {
                            Spacer(Modifier.height(8.dp))
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text("Already paid", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                Spacer(Modifier.weight(1f))
                                Text("− ${formatMUR(paidAlreadyCents)}", color = Success, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            }
                            Spacer(Modifier.height(6.dp))
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text("Balance due", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                Spacer(Modifier.weight(1f))
                                Text(formatMUR(s.dueCents), color = Warning, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                            }
                        }
                        // internal note (walk-in only) tucked under the bill
                        if (s.collect == null) {
                            Spacer(Modifier.height(10.dp))
                            OutlinedTextField(
                                value = s.comment, onValueChange = vm::setComment,
                                placeholder = { Text("Internal note (optional)", color = TextMuted, fontSize = 12.sp) },
                                maxLines = 2, textStyle = LocalTextStyle.current.copy(fontSize = 12.sp),
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }

                    if (s.splitMode) SplitAllocation(s, vm) else SingleMethodPay(s, vm)
                }
            }
        }
        // Asked FROM this pad, so hosted INSIDE it. As siblings of the pad at screen level
        // their window stacking was left to chance; nested here, "above the pad" is the only
        // possible outcome.
        if (s.pointsPickerOpen) PointsPickerDialog(s, vm)
        if (s.reasonDialogOpen) DiscountReasonDialog(s, vm)
    }
}

/** Single-method payment: the means-of-payment tiles (middle); the totals, the chosen method's
 *  entry (Amount / Cash tendered) and its numpad + Record (right). The entry cards are kept compact
 *  so the keypad fits without scrolling — a scrolling keypad is a poor POS experience. */
@Composable
private fun RowScope.SingleMethodPay(s: CounterUiState, vm: CounterViewModel) {
    // ── middle: means of payment ──
    Column(
        Modifier.weight(1f).fillMaxHeight().background(CardBg, RoundedCornerShape(16.dp)).border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(18.dp),
    ) {
        // Points are NOT one of the tiles below, and used to be. They behave like a
        // voucher: they come off the total and the grid settles whatever is left, by any
        // method. As a tile they were a RIVAL to Cash — to spend Rs 5.00 you took Rs 5.00
        // in points and then went round the pad a second time for the remaining Rs 1,277.
        //
        // Tapping only arms them; nothing is debited until Take, and tapping again takes
        // them back off. One-tap-and-done was the alternative and was rejected: reversals
        // are owner-only since rule 3, so a stray finger would mean fetching the owner.
        PointsBar(s, vm)
        // A part payment (a deposit) on a visit billed by two companies: which bill it fills
        // first. Paying in full needs no choice.
        if (s.isPartPayment && s.allocationChoices.isNotEmpty()) {
            AllocationChips(s, vm, "THIS PAYMENT GOES TO")
            Spacer(Modifier.height(12.dp))
        }
        Text("MEANS OF PAYMENT", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.2.sp)
        Spacer(Modifier.height(14.dp))
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            // Points joins the grid only once a real customer is named — never the generic
            // walk-in bucket a fresh cart bills to by default (CounterUiState.hasNamedCustomer).
            s.availableMethods.chunked(2).forEach { row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    row.forEach { m -> Box(Modifier.weight(1f)) { MethodTile(m, s.method == m) { vm.setMethod(m) } } }
                    if (row.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
        // Tyre centre only: how this payment lands on each company's bill (reads, never decides).
        if (TYRE_TILL) {
            Spacer(Modifier.weight(1f))
            TyreWhereMoneyGoes(s)
        }
    }
    // ── right: totals + entry (amount / cash tendered) + numpad + Record ──
    Column(
        Modifier.weight(1f).fillMaxHeight().background(CardBg, RoundedCornerShape(16.dp)).border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(18.dp),
    ) {
        TotalBalance(s.dueCents, s.balanceAfterCents)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PaymentEntryFields(s, vm)
            if (numPadVisible(s)) NumPad { vm.padKey(it) }
        }
        Spacer(Modifier.height(10.dp))
        s.error?.let { Text(it, color = Danger, fontSize = 13.sp); Spacer(Modifier.height(6.dp)) }
        // A refusal that cannot be acted on is a dead end. The ticket panel's inline reason
        // box sits BEHIND this pad, so a cashier who got here read "a reason is required",
        // found the pay button dead, and had to back out of the sale to fix it. Both ways
        // out now hang off the refusal itself.
        s.discountBlockReason?.let { why ->
            Text(why, color = Danger, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp)
            Spacer(Modifier.height(6.dp))
            Box(
                Modifier.fillMaxWidth().requiredHeight(44.dp)
                    .clip(RoundedCornerShape(11.dp))
                    .background(AccentSoft)
                    .border(1.5.dp, AccentLine, RoundedCornerShape(11.dp))
                    .clickable { if (s.blockAllowance.overCeiling) vm.askOwner() else vm.openReasonDialog() },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    if (s.blockAllowance.overCeiling) "Ask the owner" else "Add the reason",
                    color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp,
                )
            }
            Spacer(Modifier.height(8.dp))
        }
        // The till warning rides in the button's own label: as a line of its own it appeared
        // with the first digit typed and shrank the keypad under the cashier's finger.
        Box(
            Modifier.fillMaxWidth().height(56.dp).background(if (s.canRecord) Accent else InsetAlt, RoundedCornerShape(14.dp))
                .clickable(enabled = s.canRecord) { vm.confirm() },
            contentAlignment = Alignment.Center,
        ) {
            Text(
                if (s.busy) "Recording…"
                else if (s.cashNeedsTill) "Open the till first"
                else if (s.method == PayMethod.CREDIT) "Put ${formatMUR(s.dueCents)} on account"
                else if (s.isPartPayment) "Take ${formatMUR(s.payCents)} — ${formatMUR(s.balanceAfterCents)} left"
                else "Record ${formatMUR(s.payCents)}",
                color = if (s.canRecord) AccentInk else TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp,
            )
        }
        s.collect?.takeIf { it.status == "issued" && vm.canManage }?.let { bill ->
            var voidOpen by remember(bill.id) { mutableStateOf(false) }
            var voidWhy by remember(bill.id) { mutableStateOf("") }
            Spacer(Modifier.height(8.dp))
            Box(Modifier.fillMaxWidth().clickable { voidOpen = !voidOpen }, contentAlignment = Alignment.Center) {
                Text("Void this invoice", color = Danger, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            if (voidOpen) {
                OutlinedTextField(voidWhy, { voidWhy = it }, label = { Text("Reason for voiding (required)") }, singleLine = true, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
                Box(
                    Modifier.fillMaxWidth().height(44.dp).padding(top = 6.dp).background(if (voidWhy.isBlank()) InsetAlt else Danger, RoundedCornerShape(11.dp))
                        .clickable(enabled = voidWhy.isNotBlank()) { vm.voidInvoice(bill, voidWhy) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(if (voidWhy.isBlank()) "Enter the reason above first" else "Void ${bill.number ?: "this invoice"}",
                        color = if (voidWhy.isBlank()) TextMuted else Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

/**
 * The customer's points, offered above whichever pay mode is showing.
 *
 * Points are NOT one of the tiles below, and used to be. They behave like a voucher: they
 * come off the total and the methods settle whatever is left. As a tile they were a RIVAL
 * to Cash — to spend Rs 5.00 you took Rs 5.00 in points and then went round the pad a
 * second time for the rest.
 *
 * Tapping only arms them; nothing is debited until the money is taken, and tapping again
 * takes them back off. One-tap-and-done was the alternative and was rejected: reversals
 * are owner-only since rule 3, so a stray finger would mean fetching the owner.
 *
 * Rendered by BOTH pay modes on purpose — see the note at the SplitAllocation call site.
 */
@Composable
private fun PointsBar(s: CounterUiState, vm: CounterViewModel) {
    s.applyPointsCents ?: return
    val armed = s.pointsAppliedCents > 0
    Box(
        Modifier.fillMaxWidth().requiredHeight(56.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(if (armed) AccentSoft else Inset)
            .border(1.5.dp, if (armed) AccentLine else Hairline, RoundedCornerShape(12.dp))
            .clickable { vm.toggleApplyPoints() }
            .padding(horizontal = 14.dp),
        contentAlignment = Alignment.CenterStart,
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    if (armed) formatMUR(s.pointsAppliedCents) + " in points off this bill"
                    else s.pointsCustomerLabel + " has " + formatMUR(s.pointsWorthCents) + " in points",
                    color = TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp,
                )
                Text(
                    if (armed) {
                        // Kept short on purpose: this column is narrow and the longer
                        // wording ("stays on their balance") was being clipped mid-word.
                        val kept = (s.pointsWorthCents - s.pointsAppliedCents).coerceAtLeast(0)
                        formatMUR(s.dueAfterPointsCents) + " left to pay" +
                            (if (kept > 0) " · " + formatMUR(kept) + " kept" else "") +
                            " · tap to undo"
                    } else "Tap to choose how much of it to use",
                    color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp,
                    maxLines = 2,
                )
            }
            Text(
                if (armed) "APPLIED" else "APPLY",
                color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, letterSpacing = 0.8.sp,
            )
        }
    }
    Spacer(Modifier.height(14.dp))
}

/** Split bill: an allocation table — an amount per method — plus a numpad and Record. */
@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun RowScope.SplitAllocation(s: CounterUiState, vm: CounterViewModel) {
    // ── middle: one row per method, with its allocated amount ──
    Column(
        Modifier.weight(1f).fillMaxHeight().background(CardBg, RoundedCornerShape(16.dp)).border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        // Here too, not only in single-method mode. Applied points used to VANISH on
        // tapping Split bill — the bar lived only in SingleMethodPay while
        // pointsAppliedCents stayed set, so the rows had to add up to a total the cashier
        // could no longer see, and the points could not be taken back off. The only way
        // out was to toggle Split off again, which nothing said.
        PointsBar(s, vm)
        Text("HOW IS THE CUSTOMER PAYING?", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.2.sp)
        SPLIT_METHODS.forEach { m ->
            val focused = s.splitFocus == m
            val cents = s.splitCents(m)
            Row(
                Modifier.fillMaxWidth().height(60.dp)
                    .background(if (focused) methodHue(m).copy(alpha = 0.12f) else InsetAlt, RoundedCornerShape(13.dp))
                    .border(if (focused) 2.dp else 1.dp, if (focused) methodHue(m) else Hairline, RoundedCornerShape(13.dp))
                    .clickable { vm.setSplitFocus(m) }.padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(34.dp).background(methodHue(m), CircleShape), contentAlignment = Alignment.Center) {
                    Icon(methodIcon(m), m.label, tint = Color.White, modifier = Modifier.size(18.dp))
                }
                Spacer(Modifier.width(12.dp))
                Text(m.label, color = TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Spacer(Modifier.weight(1f))
                Text(
                    if (cents > 0) formatMUR(cents) else "—",
                    color = if (cents > 0) TextPrimary else TextMuted, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 20.sp,
                )
            }
        }
        // Two companies' bills: each part of the split is a part payment across them, and the
        // cashier picks which bill it fills first (record_checkout_payment's allocation).
        AllocationChips(s, vm, "EACH PART PAYS")
        Spacer(Modifier.weight(1f))
        Text("Credit can't be split — it's a receivable, not a tender.", color = TextMuted, fontFamily = Barlow, fontSize = 11.5.sp)
    }
    // ── right: totals + numpad (into the focused row) + Record ──
    Column(
        Modifier.weight(1f).fillMaxHeight().background(CardBg, RoundedCornerShape(16.dp)).border(1.dp, Hairline, RoundedCornerShape(16.dp)).padding(18.dp),
    ) {
        TotalBalance(s.dueCents, s.splitBalanceCents.coerceAtLeast(0), overAllocated = s.splitBalanceCents < 0)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Editing", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
            Text(s.splitFocus.label, color = methodHue(s.splitFocus), fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            Spacer(Modifier.weight(1f))
            QuickChip("Rest") { vm.fillSplitRest() }
        }
        Spacer(Modifier.height(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.Bottom) {
            NumPad { vm.splitPadKey(it) }
        }
        Spacer(Modifier.height(10.dp))
        s.error?.let { Text(it, color = Danger, fontSize = 13.sp); Spacer(Modifier.height(6.dp)) }
        // A refusal that cannot be acted on is a dead end. The ticket panel's inline reason
        // box sits BEHIND this pad, so a cashier who got here read "a reason is required",
        // found the pay button dead, and had to back out of the sale to fix it. Both ways
        // out now hang off the refusal itself.
        s.discountBlockReason?.let { why ->
            Text(why, color = Danger, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp)
            Spacer(Modifier.height(6.dp))
            Box(
                Modifier.fillMaxWidth().requiredHeight(44.dp)
                    .clip(RoundedCornerShape(11.dp))
                    .background(AccentSoft)
                    .border(1.5.dp, AccentLine, RoundedCornerShape(11.dp))
                    .clickable { if (s.blockAllowance.overCeiling) vm.askOwner() else vm.openReasonDialog() },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    if (s.blockAllowance.overCeiling) "Ask the owner" else "Add the reason",
                    color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp,
                )
            }
            Spacer(Modifier.height(8.dp))
        }
        if (s.cashNeedsTill) {
            Text("Open the till first — every payment lands on a service that gets counted.",
                color = Warning, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp)
            Spacer(Modifier.height(6.dp))
        } else if (s.splitBalanceCents != 0L && s.allocatedCents > 0) {
            Text(
                if (s.splitBalanceCents > 0) "Rs ${formatMUR(s.splitBalanceCents).removePrefix("Rs ")} still to allocate" else "Over-allocated — trim a row",
                color = Warning, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp,
            )
            Spacer(Modifier.height(6.dp))
        }
        Box(
            Modifier.fillMaxWidth().height(56.dp).background(if (s.splitCanRecord) Accent else InsetAlt, RoundedCornerShape(14.dp))
                .clickable(enabled = s.splitCanRecord) { vm.confirm() },
            contentAlignment = Alignment.Center,
        ) {
            Text(
                if (s.busy) "Recording…" else "Record ${formatMUR(s.dueCents)} split",
                color = if (s.splitCanRecord) AccentInk else TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp,
            )
        }
    }
}

/** The Total / Balance header shared by the single and split payment panels. */
@Composable
private fun TotalBalance(totalCents: Long, balanceCents: Long, overAllocated: Boolean = false) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("Total", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        Spacer(Modifier.weight(1f))
        Text(formatMUR(totalCents), color = TextPrimary, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp)
    }
    Spacer(Modifier.height(6.dp))
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("Balance", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        Spacer(Modifier.weight(1f))
        Text(formatMUR(balanceCents), color = if (balanceCents > 0 || overAllocated) Warning else Success, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 22.sp)
    }
    Spacer(Modifier.height(12.dp))
    Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
    Spacer(Modifier.height(12.dp))
}

/** One line of the bill on the payment screen's left panel. */
@Composable
private fun BillLine(qty: String, name: String, inclCents: Long) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Text(qty, color = TextMuted, fontFamily = Mono, fontSize = 14.sp, modifier = Modifier.width(30.dp))
        Text(name, color = TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 16.sp, lineHeight = 20.sp, modifier = Modifier.weight(1f).padding(end = 10.dp))
        Text(formatMUR(inclCents), color = TextPrimary, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
    }
}

/** The brand hue for each means of payment (its tile + staged-tender accent). */
private fun methodHue(m: PayMethod): Color = when (m) {
    PayMethod.CASH -> Success
    PayMethod.CARD -> Accent
    PayMethod.JUICE -> Color(0xFFE8A400)
    PayMethod.BANK -> Color(0xFF3B5B8C)
    PayMethod.CHEQUE -> Color(0xFF5A8F7B)
    PayMethod.POINTS -> Color(0xFF9B59B6)
    PayMethod.CREDIT -> Warning
}

/** A recognisable icon per method — no more anonymous "C" circles. */
private fun methodIcon(m: PayMethod): ImageVector = when (m) {
    PayMethod.CASH -> Icons.Filled.Payments          // banknotes
    PayMethod.CARD -> Icons.Filled.CreditCard        // bank card
    PayMethod.JUICE -> Icons.Filled.Smartphone       // MCB Juice — a phone wallet
    PayMethod.BANK -> Icons.Filled.AccountBalance     // bank transfer
    PayMethod.CHEQUE -> Icons.Filled.ReceiptLong      // a written cheque
    PayMethod.POINTS -> Icons.Filled.Star            // loyalty points
    PayMethod.CREDIT -> Icons.Filled.Schedule         // on account — pay later
}

/** A big means-of-payment tile with an icon (Cashmag's payment grid). */
@Composable
private fun MethodTile(m: PayMethod, selected: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    val hue = methodHue(m)
    Column(
        Modifier.fillMaxWidth().height(104.dp)
            .background(if (selected) hue.copy(alpha = 0.14f) else InsetAlt, RoundedCornerShape(16.dp))
            .border(2.dp, if (selected) hue else Hairline, RoundedCornerShape(16.dp))
            .clickable(enabled = enabled, onClick = onClick).padding(10.dp)
            .alpha(if (enabled) 1f else 0.4f),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
    ) {
        Box(Modifier.size(46.dp).background(hue, CircleShape), contentAlignment = Alignment.Center) {
            Icon(methodIcon(m), m.label, tint = Color.White, modifier = Modifier.size(24.dp))
        }
        Spacer(Modifier.height(8.dp))
        Text(m.label, color = if (selected) hue else TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp)
    }
}

/** The entry detail for the currently-selected method — Amount / Cash tendered / ref / credit.
 *  Shown in the middle column under the method tiles; the numpad that feeds it lives in the right
 *  column (see [numPadVisible]). */
@Composable
private fun PaymentEntryFields(s: CounterUiState, vm: CounterViewModel) {
    // Only a COLLECT can take a partial (a deposit) in single-method mode; a walk-in pays in
    // full (splitting is a separate mode). Credit always settles the whole remainder.
    val amountEditable = s.collect != null && s.method != PayMethod.CREDIT
    val onAmount = amountEditable && (s.padField == PadField.AMOUNT || s.method != PayMethod.CASH)
    DisplayCard(
        when {
            s.method == PayMethod.CREDIT -> "GOES ON ACCOUNT"
            // The instruction rides in the label, not a line of its own: an extra line pushed
            // the keypad's bottom row (the 0 a deposit of 500 needs) out of the column.
            s.depositEntry && s.payCents == 0L -> "DEPOSIT — TYPE THE AMOUNT"
            s.depositEntry -> "DEPOSIT"
            s.isPartPayment -> "PAYING NOW"
            else -> "AMOUNT"
        },
        formatMUR(if (s.method == PayMethod.CREDIT) s.dueCents else s.payCents),
        highlight = onAmount,
        onClick = if (amountEditable) ({ vm.focusPad(PadField.AMOUNT) }) else null,
    )
    if (amountEditable) {
        // One line, scrolling sideways: wrapping to a second line (five chips with an agreed
        // deposit) would push the keypad's bottom row out of the column.
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            QuickChip("Full") { vm.setPayCents(null) }
            // The client changed their mind at the till — one tap back to what was
            // agreed at signing, instead of retyping it (or misremembering it).
            // Shown only when the deposit is a genuine part of what is still owed:
            // nothing agreed, or less left than the deposit, and Full covers it.
            val agreed = s.collect?.sourceDocumentId?.let { s.quoteDeposits[it] } ?: 0L
            val showAgreed = s.collect != null && agreed > 0 && agreed < s.dueCents
            if (showAgreed) {
                QuickChip("Deposit ${formatMUR(agreed).removePrefix("Rs ").substringBefore(".")}", accent = true) { vm.setPayCents(agreed) }
            }
            // A deposit nobody agreed at signing (INV-0558): the pad opened on the whole
            // balance and nothing on it said "deposit", so the cashier reached for Credit,
            // which hands the car over. This clears the figure for them to type.
            QuickChip(if (showAgreed) "Other deposit" else "Deposit", accent = !showAgreed) { vm.startDepositEntry() }
            s.depositChips.forEach { cents -> QuickChip(formatMUR(cents).removePrefix("Rs ").substringBefore(".")) { vm.setPayCents(cents) } }
        }
    }
    when (s.method) {
        PayMethod.CASH -> {
            DisplayCard("CASH TENDERED", formatMUR(s.effectiveTenderCents), highlight = !onAmount,
                onClick = if (amountEditable) ({ vm.focusPad(PadField.TENDER) }) else null)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                QuickChip("Exact") { vm.setTenderCents(s.payCents) }
                s.quickTenders.forEach { cents -> QuickChip(formatMUR(cents).removePrefix("Rs ").substringBefore(".")) { vm.setTenderCents(cents) } }
            }
            Row(Modifier.fillMaxWidth().padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Change", color = TextSecondary, fontSize = 13.sp)
                Spacer(Modifier.weight(1f))
                Text(formatMUR(s.changeCents), color = Success, fontFamily = Condensed, fontSize = 20.sp, fontWeight = FontWeight.Bold)
            }
        }
        PayMethod.CREDIT -> {
            val bill = s.collect
            when {
                // A collect already knows who owes it (the invoice's customer).
                bill != null && bill.customers != null -> Text(
                    "On account for ${bill.customers.name} — ${formatMUR(s.dueCents)} stays owed on their statement. The car is handed over now.",
                    color = Warning, fontSize = 14.sp, lineHeight = 19.sp,
                )
                bill != null -> Text(
                    "This bill has no customer attached — credit needs someone to owe it.",
                    color = Warning, fontSize = 14.sp, lineHeight = 19.sp,
                )
                s.customerId != null -> Text(
                    "On account for ${s.customerText} — ${formatMUR(s.dueCents)} recorded as owed. The debt is tracked against them.",
                    color = Warning, fontSize = 14.sp, lineHeight = 19.sp,
                )
                // A walk-in credit with no customer yet — pick or CREATE one right here.
                else -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Who owes it? Credit is tracked against a customer — pick one or create a new one.", color = TextMuted, fontSize = 13.sp, lineHeight = 18.sp)
                    OutlinedTextField(
                        value = s.customerText, onValueChange = vm::setCustomerText,
                        placeholder = { Text("Search or type a new customer name", color = TextMuted) },
                        singleLine = true, modifier = Modifier.fillMaxWidth(),
                    )
                    s.customerMatches.forEach { c ->
                        Box(
                            Modifier.fillMaxWidth().background(Tile, RoundedCornerShape(10.dp)).border(1.dp, Hairline, RoundedCornerShape(10.dp))
                                .clickable { vm.pickCustomer(c) }.padding(horizontal = 12.dp, vertical = 10.dp),
                        ) { Text(c.name, color = TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp) }
                    }
                    // No exact match on a typed name → offer to create that customer.
                    val typed = s.customerText.trim()
                    if (typed.isNotEmpty() && s.customerMatches.none { it.name.equals(typed, ignoreCase = true) }) {
                        Box(
                            Modifier.fillMaxWidth().height(46.dp).background(AccentSoft, RoundedCornerShape(11.dp)).border(1.dp, AccentLine, RoundedCornerShape(11.dp))
                                .clickable(enabled = !s.busy) { vm.createCustomer(typed) },
                            contentAlignment = Alignment.Center,
                        ) { Text(if (s.busy) "Creating…" else "+ Create \"$typed\"", color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp) }
                    }
                }
            }
        }
        else -> {
            OutlinedTextField(
                value = s.refText, onValueChange = vm::setRef,
                placeholder = { Text(when (s.method) {
                    PayMethod.CARD -> "Terminal ref — e.g. T-88291"
                    PayMethod.JUICE -> "Juice ref — e.g. JU-55214"
                    PayMethod.CHEQUE -> "Cheque no. (optional)"
                    else -> "Transfer ref — e.g. MCB-2214"
                }, color = TextMuted) },
                singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
            Text(
                if (s.method == PayMethod.CHEQUE) "The cheque number is optional — leave it blank if you don't have it."
                else "Run it on the terminal / app first — the POS records the reference.",
                color = TextMuted, fontSize = 12.sp,
            )
        }
    }
}

/** Whether the chosen method needs the numpad (which lives in the right column, beside these
 *  fields). Cash always types a tender; card/juice/bank only when a collect takes a part-payment;
 *  credit types nothing. */
private fun numPadVisible(s: CounterUiState): Boolean = when (s.method) {
    PayMethod.CREDIT -> false
    PayMethod.CASH -> true
    else -> s.collect != null
}

/** The 3×4 numeric keypad shared by the cash and part-payment entry. */
@Composable
private fun NumPad(onKey: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf(listOf("1", "2", "3"), listOf("4", "5", "6"), listOf("7", "8", "9"), listOf(".", "0", "⌫")).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                row.forEach { k ->
                    Box(
                        Modifier.weight(1f).height(48.dp).background(InsetAlt, RoundedCornerShape(12.dp)).clickable { onKey(k) },
                        contentAlignment = Alignment.Center,
                    ) { Text(k, color = TextPrimary, fontSize = 20.sp, fontWeight = FontWeight.SemiBold) }
                }
            }
        }
    }
}

// ─── Corrections: reverse a payment / issue a credit note (owner-manager) ─────
@Composable
private fun PaymentActionDialog(p: mu.carfection.pos.core.network.TodayPaymentDto, reversedIds: Set<String>, vm: CounterViewModel) {
    var reason by remember { mutableStateOf("") }
    val isReversalRow = p.reversesPaymentId != null
    val alreadyReversed = p.id in reversedIds
    Dialog(onDismissRequest = vm::closePaymentAction) {
        Column(
            Modifier.widthIn(max = 440.dp).fillMaxWidth(0.94f).background(CardBg, RoundedCornerShape(22.dp)).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Correct this payment", color = TextPrimary, fontFamily = Condensed, fontSize = 20.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
            Text("${p.documents?.number ?: "Invoice"} · ${p.documents?.customers?.name ?: "—"} · ${formatMUR(mu.carfection.pos.core.money.rupeesToCents(p.amount))}", color = TextSecondary, fontSize = 13.sp)
            Spacer(Modifier.height(2.dp))
            when {
                isReversalRow -> Text("This entry IS a reversal — there's nothing further to undo on it.", color = TextMuted, fontSize = 13.sp)
                alreadyReversed -> Text("This payment has already been reversed.", color = TextMuted, fontSize = 13.sp)
                else -> {
                    val from = payMethodOfWire(p.method)
                    val targets = if (from != null) methodChangeTargets(from, vm.canManage) else emptyList()

                    // ── change how it was paid (card declined at the terminal, etc.) ──
                    if (targets.isNotEmpty()) {
                        LaunchedEffect(p.id) { vm.startMethodChange(p) }
                        val cs by vm.state.collectAsState()
                        Text("Change payment method", color = TextPrimary, fontFamily = Condensed,
                            fontSize = 15.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp)
                        Text("Same amount, same bill — for a card declined at the terminal, run the new tender first.",
                            color = TextMuted, fontSize = 12.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                            targets.forEach { m ->
                                val on = m == cs.methodChangePick
                                Box(
                                    Modifier.weight(1f).clip(RoundedCornerShape(10.dp))
                                        .background(if (on) Accent else InsetAlt)
                                        .clickable { vm.pickMethodChange(m) }
                                        .padding(vertical = 9.dp),
                                    contentAlignment = Alignment.Center,
                                ) { Text(m.label, color = if (on) AccentInk else TextPrimary, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold) }
                            }
                        }
                        if (cs.methodChangePick != PayMethod.CASH) {
                            OutlinedTextField(
                                cs.methodChangeRef, { vm.setMethodChangeRef(it) },
                                label = { Text(if (cs.methodChangePick == PayMethod.CHEQUE) "Cheque no. (optional)" else "New reference") },
                                singleLine = true, modifier = Modifier.fillMaxWidth(),
                            )
                        } else {
                            OutlinedTextField(
                                cs.methodChangeTenderText, { vm.setMethodChangeTender(it) },
                                label = { Text("Cash received (optional)") },
                                placeholder = { Text("exact — ${formatMUR(mu.carfection.pos.core.money.rupeesToCents(p.amount))}") },
                                singleLine = true, modifier = Modifier.fillMaxWidth(),
                                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Decimal),
                            )
                            val owed = mu.carfection.pos.core.money.rupeesToCents(p.amount)
                            val given = cs.methodChangeTenderText.trim().toDoubleOrNull()
                                ?.let { mu.carfection.pos.core.money.rupeesToCents(it) }
                            if (given != null && given > owed) {
                                Text("Change to hand back: ${formatMUR(given - owed)}", color = TextMuted, fontSize = 12.sp)
                            }
                        }
                        val needRef = cs.methodChangePick != PayMethod.CASH &&
                            cs.methodChangePick != PayMethod.CHEQUE && cs.methodChangeRef.isBlank()
                        ActionButton(
                            "Change to ${cs.methodChangePick.label}",
                            if (needRef) "Enter the new reference first." else "Books the new tender, reverses the old one, reprints the slip.",
                            Accent, AccentInk, enabled = !needRef,
                        ) { vm.confirmMethodChange() }
                    }

                    // ── reverse / refund stay owner-manager only ────────────────────
                    if (vm.canManage) {
                        if (targets.isNotEmpty()) Spacer(Modifier.height(4.dp))
                        ActionButton("Refund — issue credit note", "Reverses the whole invoice and restocks any products.", Accent, AccentInk) { vm.refundInvoice(p) }
                        // The owner reads this reason in the back office (Activity, Traceability,
                        // Cash Flow) — reversing without saying why is not allowed.
                        OutlinedTextField(
                            reason, { reason = it },
                            label = { Text("Reason for reversing (required)") },
                            singleLine = true, modifier = Modifier.fillMaxWidth(),
                        )
                        ActionButton(
                            "Reverse this payment only",
                            if (reason.isBlank()) "Enter the reason above first." else "Undoes just this payment; the invoice becomes unpaid again.",
                            InsetAlt, if (reason.isBlank()) TextMuted else TextPrimary,
                            enabled = reason.isNotBlank(),
                        ) { vm.reverseThisPayment(p, reason.trim()) }
                    } else if (targets.isEmpty()) {
                        Text("Ask an owner or manager to correct this one.", color = TextMuted, fontSize = 13.sp)
                    }
                }
            }
            Box(
                Modifier.fillMaxWidth().height(48.dp).clickable(onClick = vm::closePaymentAction),
                contentAlignment = Alignment.Center,
            ) { Text("Cancel", color = TextSecondary, fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold) }
        }
    }
}

@Composable
private fun ActionButton(title: String, sub: String, bg: Color, fg: Color, enabled: Boolean = true, onClick: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(bg, RoundedCornerShape(13.dp)).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 15.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(title, color = fg, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Text(sub, color = if (bg == Accent) AccentInk.copy(alpha = 0.85f) else TextMuted, fontSize = 11.5.sp, lineHeight = 15.sp)
    }
}

@Composable
private fun Notice(msg: String, onGone: () -> Unit) {
    androidx.compose.runtime.LaunchedEffect(msg) { kotlinx.coroutines.delay(2200); onGone() }
    Box(Modifier.fillMaxSize().padding(bottom = 26.dp), contentAlignment = Alignment.BottomCenter) {
        Box(Modifier.background(Color(0xF01B2733), RoundedCornerShape(11.dp)).padding(horizontal = 20.dp, vertical = 13.dp)) {
            Text(msg, color = Color.White, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun DisplayCard(label: String, value: String, highlight: Boolean = false, onClick: (() -> Unit)? = null) {
    Column(
        Modifier
            .fillMaxWidth()
            .background(Inset, RoundedCornerShape(12.dp))
            .border(1.5.dp, if (highlight) AccentLine else Hairline, RoundedCornerShape(12.dp))
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Text(label, color = TextMuted, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
        Text(value, color = TextPrimary, fontFamily = Condensed, fontSize = 19.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun QuickChip(label: String, accent: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier
            .height(36.dp)
            .background(if (accent) AccentSoft else InsetAlt, RoundedCornerShape(10.dp))
            .border(1.dp, if (accent) AccentLine else Hairline, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (accent) Accent else TextSecondary, fontFamily = Mono, fontSize = 13.sp, fontWeight = FontWeight.Bold) }
}

// ─── Sales held on this tablet (rung offline) ────────────────────────────────

/**
 * The strip that appears whenever this tablet is holding money the books have not seen.
 * It is deliberately loud: a held sale that nobody notices before closing time is the one
 * way this feature could cost the studio a sale.
 */
@Composable
private fun HeldSalesStrip(s: CounterUiState, vm: CounterViewModel) {
    val held = s.heldSales
    if (held.isEmpty()) return
    val blocked = s.blockedSales.size
    Row(
        Modifier.fillMaxWidth()
            .background(Color(0x1FF0A020), RoundedCornerShape(14.dp))
            .border(1.dp, Color(0x59F0A020), RoundedCornerShape(14.dp))
            .clickable { vm.openHeldSales() }
            .padding(horizontal = 14.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.size(9.dp).background(Warning, CircleShape))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                if (blocked > 0) "$blocked of ${held.size} held sales need attention"
                else "${held.size} sale${if (held.size == 1) "" else "s"} waiting to reach the server",
                color = TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp,
            )
            Text(
                "${formatMUR(s.heldTotalCents)} taken on this tablet · don't close the till until these are filed",
                color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp,
            )
        }
        Text("View →", color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp)
    }
}

@Composable
private fun HeldSalesDialog(s: CounterUiState, vm: CounterViewModel) {
    Dialog(onDismissRequest = vm::closeHeldSales, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            Modifier.widthIn(max = 760.dp).fillMaxWidth(0.96f).heightIn(max = 620.dp)
                .background(CardBg, RoundedCornerShape(20.dp)).padding(20.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("SALES ON THIS TABLET", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 20.sp, letterSpacing = 1.5.sp, color = TextPrimary)
                Text(
                    "rung offline · they file themselves once the tablet is back online",
                    fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted, modifier = Modifier.weight(1f),
                )
                Box(
                    Modifier.height(38.dp).background(Accent, RoundedCornerShape(11.dp))
                        .clickable { vm.syncHeldNow() }.padding(horizontal = 14.dp),
                    contentAlignment = Alignment.Center,
                ) { Text("Try now", color = AccentInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp) }
                Box(
                    Modifier.size(38.dp).border(1.dp, Hairline, RoundedCornerShape(11.dp)).clickable { vm.closeHeldSales() },
                    contentAlignment = Alignment.Center,
                ) { Text("✕", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp) }
            }
            Spacer(Modifier.height(14.dp))
            if (s.offlineSales.isEmpty()) {
                Text(
                    "Nothing held. Sales rung while the tablet is offline appear here until they reach the server.",
                    color = TextMuted, fontFamily = Barlow, fontSize = 13.sp, modifier = Modifier.padding(vertical = 24.dp),
                )
            } else LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(s.offlineSales, key = { it.saleKey }) { row -> HeldSaleRow(row, vm) }
            }
        }
    }
}

@Composable
private fun HeldSaleRow(row: mu.carfection.pos.core.sync.OfflineSaleRow, vm: CounterViewModel) {
    val synced = row.status == mu.carfection.pos.core.sync.OfflineSaleRow.STATUS_SYNCED
    val blocked = row.status == mu.carfection.pos.core.sync.OfflineSaleRow.STATUS_BLOCKED
    val at = remember(row.capturedAt) {
        java.time.format.DateTimeFormatter.ofPattern("dd MMM HH:mm")
            .withZone(java.time.ZoneId.systemDefault())
            .format(java.time.Instant.ofEpochMilli(row.capturedAt))
    }
    Column(
        Modifier.fillMaxWidth().background(Tile, RoundedCornerShape(13.dp))
            .border(1.dp, if (blocked) Color(0x59D63A3A) else Hairline, RoundedCornerShape(13.dp))
            .padding(13.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(8.dp).background(if (synced) Success else if (blocked) Danger else Warning, CircleShape))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    // Once filed, the number the customer's real invoice carries is the
                    // useful identity — the device reference stops mattering.
                    if (synced) "${row.invoiceNumber ?: "Filed"} · was ${row.localRef}" else row.localRef,
                    color = TextPrimary, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 13.5.sp,
                )
                Text(
                    "$at · ${row.customerLabel}",
                    color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp,
                )
            }
            Text(formatMUR(row.totalCents), color = TextPrimary, fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 17.sp)
        }
        Text(
            when {
                synced -> "Filed — this sale is in the books, and reprints from Sales history."
                blocked -> "The till this was rung on has closed, so it can't be filed there. " +
                    "An owner or manager can file it on the open till instead."
                else -> "Waiting for the network. It files itself the moment the tablet is back online."
            },
            color = if (blocked) Danger else TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, lineHeight = 15.sp,
        )
        if (blocked && vm.canManage) {
            Box(
                Modifier.height(40.dp).background(Accent, RoundedCornerShape(11.dp))
                    .clickable { vm.refileHeldSale(row.saleKey) }.padding(horizontal = 16.dp),
                contentAlignment = Alignment.Center,
            ) { Text("File on this till", color = AccentInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp) }
        }
    }
}

// ─── Sales history: past sales + reprint ─────────────────────────────────────

@Composable
private fun HistoryDialog(s: CounterUiState, vm: CounterViewModel) {
    Dialog(onDismissRequest = vm::closeHistory, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            Modifier.widthIn(max = 780.dp).fillMaxWidth(0.96f).heightIn(max = 640.dp)
                .background(CardBg, RoundedCornerShape(20.dp)).padding(20.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("SALES HISTORY", fontFamily = Condensed, fontWeight = FontWeight.Bold, fontSize = 20.sp, letterSpacing = 1.5.sp, color = TextPrimary)
                Text("tap a sale to view & reprint its receipt", fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.sp, color = TextMuted, modifier = Modifier.weight(1f))
                Box(
                    Modifier.size(38.dp).border(1.dp, Hairline, RoundedCornerShape(11.dp)).clickable { vm.closeHistory() },
                    contentAlignment = Alignment.Center,
                ) { Text("✕", color = TextSecondary, fontSize = 15.sp) }
            }
            Spacer(Modifier.height(12.dp))
            // Focused on open: a scanner is a keyboard, so the burst needs somewhere to land.
            // Without this the operator has to tap the field before scanning, which defeats
            // the point of holding a scanner in one hand and the receipt in the other.
            val scanFocus = remember { FocusRequester() }
            LaunchedEffect(Unit) { runCatching { scanFocus.requestFocus() } }
            FilledInput(
                value = s.historyQuery, onValueChange = vm::setHistoryQuery,
                placeholder = "Scan a receipt, or search by number or customer…",
                modifier = Modifier.fillMaxWidth().focusRequester(scanFocus), height = 44.dp, bg = Inset, leadingSearch = true,
            )
            Spacer(Modifier.height(10.dp))
            val q = s.historyQuery.trim().lowercase()
            val rows = s.history.filter {
                q.isEmpty() || (it.number ?: "").lowercase().contains(q) || (it.customers?.name ?: "").lowercase().contains(q)
            }
            when {
                s.historyBusy -> Box(Modifier.fillMaxWidth().height(180.dp), contentAlignment = Alignment.Center) {
                    Text("Loading…", color = TextMuted, fontFamily = Barlow)
                }
                rows.isEmpty() -> Box(Modifier.fillMaxWidth().height(180.dp), contentAlignment = Alignment.Center) {
                    Text(if (q.isEmpty()) "No sales yet." else "Nothing matches \"$q\".", color = TextMuted, fontFamily = Barlow, fontSize = 13.sp)
                }
                else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(rows, key = { it.id }) { h ->
                        Row(
                            Modifier.fillMaxWidth().background(Tile, RoundedCornerShape(12.dp))
                                .border(1.dp, Color(0x0F0F1A24), RoundedCornerShape(12.dp))
                                .clickable { vm.viewHistoryReceipt(h) }
                                .padding(horizontal = 13.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp),
                        ) {
                            Text(h.number ?: "—", fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 12.5.sp, color = TextSecondary, modifier = Modifier.width(88.dp))
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(h.customers?.name ?: "Walk-in", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(historyDate(h.issuedAt), fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.sp, color = TextMuted)
                            }
                            HistoryStatusChip(h.status)
                            Text(formatMUR(mu.carfection.pos.core.money.rupeesToCents(h.totalIncl)), fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextPrimary)
                        }
                    }
                }
            }
        }
    }
}

private fun historyDate(iso: String?): String = runCatching {
    java.time.OffsetDateTime.parse(iso!!)
        .atZoneSameInstant(java.time.ZoneOffset.ofHours(4))
        .format(java.time.format.DateTimeFormatter.ofPattern("d MMM yyyy · HH:mm"))
}.getOrDefault(iso?.take(10) ?: "—")

@Composable
private fun HistoryStatusChip(status: String) {
    val (bg, fg, label) = when (status.lowercase()) {
        "paid" -> Triple(Color(0x261FA361), Success, "PAID")
        "partly_paid" -> Triple(Color(0x26C17A00), Warning, "PART-PAID")
        "voided" -> Triple(Color(0x1AD63A3A), Danger, "VOIDED")
        else -> Triple(InsetAlt, TextSecondary, "UNPAID")
    }
    Box(Modifier.height(24.dp).background(bg, RoundedCornerShape(12.dp)).padding(horizontal = 10.dp), contentAlignment = Alignment.Center) {
        Text(label, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 0.5.sp, color = fg)
    }
}

@Composable
private fun ViewReceiptDialog(doc: mu.carfection.pos.core.hardware.ReceiptDoc, documentId: String?, onPrint: () -> Unit, onClose: () -> Unit, onShare: (() -> Unit)? = null, onEmail: (() -> Unit)? = null) {
    Dialog(onDismissRequest = onClose) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ReceiptPaper(doc, Modifier.width(310.dp).heightIn(max = 520.dp).verticalScroll(rememberScrollState()))
            Row(Modifier.width(310.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Box(
                    Modifier.weight(1f).height(48.dp).background(CardBg, RoundedCornerShape(12.dp)).border(1.dp, Hairline, RoundedCornerShape(12.dp)).clickable(onClick = onClose),
                    contentAlignment = Alignment.Center,
                ) { Text("Close", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary) }
                Box(
                    Modifier.weight(1.4f).height(48.dp).background(Accent, RoundedCornerShape(12.dp)).clickable(onClick = onPrint),
                    contentAlignment = Alignment.Center,
                ) { Text("Print again", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.5.sp, color = AccentInk) }
            }
            if (onShare != null) Box(
                Modifier.width(310.dp).height(48.dp).background(CardBg, RoundedCornerShape(12.dp)).border(1.dp, Hairline, RoundedCornerShape(12.dp)).clickable(onClick = onShare),
                contentAlignment = Alignment.Center,
            ) { Text("Send on WhatsApp", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextPrimary) }
            if (onEmail != null) Box(
                Modifier.width(310.dp).height(48.dp).background(CardBg, RoundedCornerShape(12.dp)).border(1.dp, Hairline, RoundedCornerShape(12.dp)).clickable(onClick = onEmail),
                contentAlignment = Alignment.Center,
            ) { Text("Email", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextPrimary) }
            // A past sale's A4 invoice on the laptop's printer — every company's bill of it.
            if (documentId != null) Box(Modifier.width(310.dp).background(CardBg, RoundedCornerShape(12.dp))) {
                mu.carfection.pos.ui.PrintOnLaptopButton(documentId = documentId, group = true, modifier = Modifier.fillMaxWidth(), fillWidth = true)
            }
        }
    }
}

/** Where a part payment goes on a two-company visit: one chip per company, or both shared. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AllocationChips(s: CounterUiState, vm: CounterViewModel, title: String) {
    val choices = s.allocationChoices
    if (choices.isEmpty()) return
    Text(title, color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.2.sp)
    Spacer(Modifier.height(6.dp))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        choices.forEach { (value, label) ->
            val on = s.allocation == value
            Box(
                Modifier.height(36.dp).background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(18.dp))
                    .border(1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(18.dp))
                    .clickable { vm.setAllocation(value) }.padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) { Text(label, color = if (on) Accent else TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp, maxLines = 1) }
        }
    }
}

/**
 * A several-company till's bills, one chip each — the company and what its bill comes to. The
 * lit chip is the bill the Discount row edits; a bill that can't be charged yet shows in red.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CompanyBillChips(s: CounterUiState, onPick: (String) -> Unit) {
    val focus = s.focusBill?.company?.id
    Text(
        if (s.tillBills.size > 1) "DISCOUNT ON" else "BILLED BY",
        color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.2.sp,
    )
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        s.tillBills.forEach { b ->
            val on = b.company.id == focus
            val bad = b.blockReason != null
            Row(
                Modifier.height(34.dp)
                    .background(if (on) AccentSoft else InsetAlt, RoundedCornerShape(17.dp))
                    .border(1.dp, if (bad) Danger else if (on) AccentLine else Hairline, RoundedCornerShape(17.dp))
                    .clickable { onPick(b.company.id) }.padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(b.name, color = if (on) Accent else TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.5.sp, maxLines = 1)
                Text(formatMUR(b.totals.totalCents), color = TextMuted, fontFamily = Mono, fontSize = 11.5.sp, maxLines = 1)
                if (!b.company.vatRegistered) Text("NO VAT", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 9.5.sp)
            }
        }
    }
}

// ─── Success ─────────────────────────────────────────────────────────────────

@Composable
private fun SaleDone(
    result: mu.carfection.pos.core.data.SaleResult,
    receipt: mu.carfection.pos.core.hardware.ReceiptDoc?,
    /** A two-company sale's other bills' slips, after [receipt]'s. Empty for a one-company sale. */
    moreReceipts: List<mu.carfection.pos.core.hardware.ReceiptDoc> = emptyList(),
    methodLabel: String,
    customerLabel: String,
    canVoid: Boolean,
    onPrint: () -> Unit,
    onVoid: (String?) -> Unit, // the typed reason; null where the books carry none (undo / credit note)
    onNewSale: () -> Unit,
    onDone: () -> Unit,
) {
    val receivedCents = result.totalCents + result.changeCents // what the customer handed over
    Dialog(onDismissRequest = {}, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Row(
            Modifier.widthIn(max = 960.dp).fillMaxWidth(0.97f).background(CardBg, RoundedCornerShape(22.dp)).padding(26.dp),
            horizontalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            // ── left: sale complete + actions (scrolls on the small checkout tablet) ──
            Column(Modifier.weight(1.15f).verticalScroll(rememberScrollState())) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("Sale complete", color = TextPrimary, fontFamily = Condensed, fontSize = 26.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp)
                        Text(
                            // Rung offline: name the reference the customer is holding, and be
                            // straight that the invoice does not exist yet.
                            if (result.offlineRef != null)
                                "${result.offlineRef} · paid in ${methodLabel.lowercase()} · invoice follows when back online"
                            else if (result.bills.size > 1) "Invoices ${result.bills.joinToString(" + ") { it.number ?: "—" }} · ${if (result.onAccount) "on account" else "paid in ${methodLabel.lowercase()}"}"
                            else "Invoice ${result.number ?: "—"} · ${if (result.onAccount) "on account" else "paid in ${methodLabel.lowercase()}"}",
                            color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 12.5.sp,
                        )
                    }
                    Box(
                        Modifier.height(42.dp).border(1.dp, Hairline, RoundedCornerShape(12.dp)).clickable(onClick = onDone).padding(horizontal = 15.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("←  Back to POS", color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.5.sp) }
                }
                Spacer(Modifier.height(24.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    val statusColor = when {
                        result.offlineRef != null -> Warning
                        result.onAccount -> Warning
                        else -> Success
                    }
                    Box(Modifier.size(8.dp).background(statusColor, CircleShape))
                    Text(
                        when {
                            // The money is in the drawer; what is outstanding is the paperwork.
                            result.offlineRef != null -> "PAID · HELD ON THIS TABLET"
                            result.onAccount -> "RECORDED ON ACCOUNT"
                            else -> "PAYMENT CONFIRMED"
                        },
                        color = statusColor, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, letterSpacing = 1.2.sp,
                    )
                }
                Spacer(Modifier.height(6.dp))
                Text(formatMUR(if (result.onAccount) result.totalCents else receivedCents), color = TextPrimary, fontFamily = Condensed, fontSize = 46.sp, fontWeight = FontWeight.Bold)
                Text(
                    // On a collect the debtor is the bill's customer, not the walk-in field.
                    if (result.onAccount) "owed by ${result.debtor ?: customerLabel} — shows on their statement" +
                        (if (result.fromCollect) " · car handed over" else "")
                    else "received from ${result.debtor ?: customerLabel} · change ${formatMUR(result.changeCents)}",
                    color = TextSecondary, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 13.sp,
                )
                Spacer(Modifier.height(20.dp))
                // Reversing a payment or voiding a bill needs a WHY the owner can read in
                // the back office. The undo-handover and credit-note paths carry no reason
                // field in the books, so they confirm directly.
                var voidPromptOpen by remember { mutableStateOf(false) }
                var voidReason by remember { mutableStateOf("") }
                // A payment reversal (single OR split-collect) needs a typed reason; a void does too.
                val isSplitReverse = result.paymentIds.isNotEmpty() && result.fromCollect
                val voidNeedsReason = result.paymentId != null || isSplitReverse || (result.onAccount && !result.fromCollect)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    // printed automatically at payment — this re-sends the same slip
                    Box(
                        Modifier.height(48.dp).background(Accent, RoundedCornerShape(12.dp)).clickable(onClick = onPrint).padding(horizontal = 20.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("Print again", color = AccentInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.5.sp) }
                    // The A4 invoice on the laptop's printer. An offline sale has no invoice yet.
                    if (result.offlineRef == null) mu.carfection.pos.ui.PrintOnLaptopButton(
                        documentId = result.invoiceId,
                        group = result.bills.size > 1,
                    )
                    // Nothing to void until the sale is in the books: an offline sale lives
                    // only on this tablet, so there is no document, payment or credit note
                    // for the button to act on.
                    if (canVoid && result.offlineRef == null) Box(
                        Modifier.height(48.dp).border(1.dp, Color(0x59D63A3A), RoundedCornerShape(12.dp))
                            .clickable { if (voidNeedsReason) voidPromptOpen = !voidPromptOpen else onVoid(null) }
                            .padding(horizontal = 18.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text(when {
                        result.onAccount && result.fromCollect -> "Undo handover — job back to Ready"
                        result.onAccount -> "Void sale"
                        isSplitReverse -> "Reverse the split payment"
                        else -> "Void — refund & restock"
                    }, color = Danger, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp) }
                }
                if (voidPromptOpen) {
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        voidReason, { voidReason = it },
                        label = { Text(if (result.paymentId != null) "Reason for reversing (required)" else "Reason for voiding (required)") },
                        singleLine = true, modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(8.dp))
                    Box(
                        Modifier.fillMaxWidth().height(46.dp)
                            .background(if (voidReason.isBlank()) InsetAlt else Danger, RoundedCornerShape(12.dp))
                            .clickable(enabled = voidReason.isNotBlank()) { onVoid(voidReason.trim()) },
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            if (voidReason.isBlank()) "Enter the reason above first" else "Confirm — this goes in the books",
                            color = if (voidReason.isBlank()) TextMuted else Color.White,
                            fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp,
                        )
                    }
                }
                Spacer(Modifier.height(16.dp))
                // next sale, one tap away (mirrors the "new ticket ready" row)
                Row(
                    Modifier.fillMaxWidth().background(Tile, RoundedCornerShape(14.dp)).border(1.dp, Hairline, RoundedCornerShape(14.dp)).padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(Modifier.size(38.dp).background(AccentSoft, CircleShape), contentAlignment = Alignment.Center) {
                        Text("+", color = Accent, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("New sale ready", color = TextPrimary, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                        Text("Counter is clear — start the next customer", color = TextMuted, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp)
                    }
                    Box(
                        Modifier.height(40.dp).background(Accent, RoundedCornerShape(11.dp)).clickable(onClick = onNewSale).padding(horizontal = 16.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("Start  →", color = AccentInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.5.sp) }
                }
            }
            // ── right: the slip exactly as it printed (styled paper, no stamps) ─
            Box(Modifier.weight(0.9f), contentAlignment = Alignment.TopCenter) {
                if (receipt != null && moreReceipts.isEmpty()) ReceiptPaper(
                    receipt,
                    Modifier.width(300.dp).heightIn(max = 560.dp).verticalScroll(rememberScrollState()),
                ) else if (receipt != null) {
                    // One slip per company, in the order they printed.
                    Column(
                        Modifier.width(300.dp).heightIn(max = 560.dp).verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) { (listOf(receipt) + moreReceipts).forEach { ReceiptPaper(it, Modifier.fillMaxWidth()) } }
                }
            }
        }
    }
}

private val PaperBg = Color(0xFFF7F5EF)          // warm receipt paper
private val PaperInk = Color(0xFF23201A)         // near-black print
private val PaperFaint = Color(0xFF8A8578)       // secondary print
private val PaperRule = Color(0x33231F17)        // dashed separators

/** Money as the slip prints it: "Rs 1,320.00". */
private fun rsSlip(cents: Long): String {
    val neg = cents < 0; val a = if (neg) -cents else cents
    val grouped = (a / 100).toString().reversed().chunked(3).joinToString(",").reversed()
    return (if (neg) "-" else "") + "Rs $grouped.${(a % 100).toString().padStart(2, '0')}"
}

/** Plain 2dp, NO thousands separator — the studio's slip reads "2233.00", not "Rs 2,233.00". */
private fun plainSlip(cents: Long): String {
    val neg = cents < 0; val a = if (neg) -cents else cents
    return (if (neg) "-" else "") + "${a / 100}.${(a % 100).toString().padStart(2, '0')}"
}

/** The on-screen paper slip — styled to the studio's retail receipt (no PAID stamp). */
@Composable
internal fun ReceiptPaper(d: mu.carfection.pos.core.hardware.ReceiptDoc, modifier: Modifier = Modifier) {
    Box(modifier) {
    Column(
        Modifier.fillMaxWidth().background(PaperBg, RoundedCornerShape(4.dp)).border(1.dp, Color(0x1A231F17), RoundedCornerShape(4.dp))
            .padding(horizontal = 22.dp, vertical = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        // header — the studio logo above the name, exactly as the printed slip
        d.biz.logoFile?.let { path ->
            coil.compose.AsyncImage(
                model = java.io.File(path),
                contentDescription = null,
                modifier = Modifier.fillMaxWidth().height(40.dp).padding(bottom = 6.dp),
                contentScale = androidx.compose.ui.layout.ContentScale.Fit,
            )
        }
        // The logo already carries the studio's name — printing it again duplicates it,
        // exactly as the paper slip does.
        if (d.biz.logoFile == null) {
            Text(d.biz.name.uppercase(), color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, letterSpacing = 0.5.sp, textAlign = TextAlign.Center)
        }
        // "Helvetia, 80840 Moka, MU" reads as two centred lines, as on the paper.
        d.biz.address?.takeIf { it.isNotBlank() }?.split(",", limit = 2)?.forEach { part ->
            val t = part.trim()
            if (t.isNotEmpty()) Text(t, color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.sp, lineHeight = 13.sp, textAlign = TextAlign.Center)
        }

        DashRule()
        // ── the numbered sale block ─────────────────────────────────────────────
        d.ticketNo?.let {
            Text("No. $it", color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, textAlign = TextAlign.Center)
        }
        // Mirrors ReceiptText.render: a sale rung offline claims no fiscal number, it
        // states what it is. The screen slip and the paper slip must never disagree.
        if (d.offlineRef != null) {
            Text("PROVISIONAL SALE SLIP", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, textAlign = TextAlign.Center)
            Text("Ref ${d.offlineRef}", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, textAlign = TextAlign.Center)
            Text("Not a VAT invoice.", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.sp, textAlign = TextAlign.Center)
            Text("Your VAT invoice is issued when this till is back online.", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.sp, lineHeight = 13.sp, textAlign = TextAlign.Center)
        } else if (d.invoiceNo != null) {
            Text((if (d.biz.vatRegistered) "NUM VAT INVOICE " else "NUM INVOICE ") + d.invoiceNo, color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, textAlign = TextAlign.Center)
        }
        d.billNo?.let { Text("Bill $it", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, textAlign = TextAlign.Center) }
        Text(d.saleModeLabel, color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.sp, textAlign = TextAlign.Center)
        Text(d.dateTime, color = PaperFaint, fontFamily = Mono, fontSize = 10.sp, textAlign = TextAlign.Center)
        // Who it was for — "Walk-in" when nobody was named, never blank.
        d.customer.takeIf { it.isNotBlank() }?.let {
            Text("Customer : $it", color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.5.sp, textAlign = TextAlign.Center)
        }
        // A business client's own fiscal numbers, under their name — mirrors ReceiptText.render,
        // so the screen slip and the printed slip never disagree.
        d.customerBrn?.takeIf { it.isNotBlank() }?.let {
            Text("BRN : $it", color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.5.sp, textAlign = TextAlign.Center)
        }
        d.customerVatNo?.takeIf { it.isNotBlank() }?.let {
            Text("VAT No : " + it.removePrefix("VAT").trim(), color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.5.sp, textAlign = TextAlign.Center)
        }
        DashRule()
        // ── items: Qty | Designation | UP | Total ───────────────────────────────
        @Composable
        fun ItemsTable(rawLines: List<mu.carfection.pos.core.hardware.ReceiptLine>) {
            Row(Modifier.fillMaxWidth().padding(bottom = 2.dp)) {
                Text("Qty", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 9.5.sp, modifier = Modifier.width(24.dp))
                Text("Designation", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 9.5.sp, modifier = Modifier.weight(1f))
                Text("UP", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 9.5.sp, textAlign = TextAlign.End, modifier = Modifier.padding(start = 6.dp).width(58.dp))
                Text("Total", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 9.5.sp, textAlign = TextAlign.End, modifier = Modifier.padding(start = 8.dp).width(62.dp))
            }
            // The same per-car grouping the printed slip and the web card use — the paper in
            // the customer's hand and the copy in their inbox are one document.
            val lines = mu.carfection.pos.core.hardware.orderByCar(rawLines) { it.plate }
            val plates = lines.map { it.plate }.distinct()
            lines.forEachIndexed { i, l ->
                if (plates.size > 1 && (i == 0 || lines[i - 1].plate != l.plate)) {
                    Row(Modifier.fillMaxWidth().padding(top = if (i == 0) 0.dp else 5.dp, bottom = 1.dp)) {
                        Text(l.plate ?: "Other items", color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, modifier = Modifier.weight(1f))
                        Text(
                            plainSlip(lines.filter { it.plate == l.plate }.sumOf { it.inclCents }),
                            color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, textAlign = TextAlign.End,
                        )
                    }
                }
                Row(Modifier.fillMaxWidth().padding(vertical = 1.dp), verticalAlignment = Alignment.Top) {
                    Text("${if (l.qty % 1.0 == 0.0) l.qty.toInt() else l.qty}", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.sp, modifier = Modifier.width(24.dp))
                    Text(l.title, color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, lineHeight = 14.sp, modifier = Modifier.weight(1f))
                    Text(plainSlip(l.unitInclCents), color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.sp, textAlign = TextAlign.End, softWrap = false, maxLines = 1, modifier = Modifier.padding(start = 6.dp).width(58.dp))
                    Text(plainSlip(l.inclCents), color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, textAlign = TextAlign.End, softWrap = false, maxLines = 1, modifier = Modifier.padding(start = 8.dp).width(62.dp))
                }
                // What this line saved — only when there was a saving.
                if (l.discountInclCents > 0) {
                    Text("Initial price : ${plainSlip(l.grossInclCents)}", color = PaperFaint, fontFamily = Mono, fontSize = 9.5.sp, modifier = Modifier.fillMaxWidth())
                    Text(
                        if (l.discountPct > 0) "Discount ${"%.1f".format(l.discountPct)}% / ${plainSlip(l.discountInclCents)}"
                        else "Discount : ${plainSlip(l.discountInclCents)}",
                        color = PaperFaint, fontFamily = Mono, fontSize = 9.5.sp, modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
        val hasItems = d.lines.isNotEmpty() || d.consolidatedSections.isNotEmpty()
        if (d.consolidatedSections.isNotEmpty()) {
            // ── one section per invoice this settlement paid off ────────────────────
            d.consolidatedSections.forEachIndexed { i, sec ->
                if (i > 0) DashRule()
                Text("Invoice ${sec.invoiceNo ?: "—"}", color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 12.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(bottom = 3.dp))
                ItemsTable(sec.lines)
                SlipRow("    Subtotal :", plainSlip(sec.subtotalCents))
                if (sec.discountCents > 0) SlipRow("    Discount :", plainSlip(sec.discountCents))
                SlipRow("    Invoice total :", plainSlip(sec.totalCents), strong = true)
            }
            DashRule()
        } else if (d.lines.isNotEmpty()) {
            ItemsTable(d.lines)
            DashRule()
            // ── totals: Subtotal is PRE-discount, so the saving is visible ───────
            SlipRow("    Subtotal :", plainSlip(d.subtotalCents))
            if (d.discountCents > 0) SlipRow("    Discount :", plainSlip(d.discountCents))
        }
        Text(
            "${if (d.consolidatedSections.isNotEmpty()) "Grand total" else "Total"}: ${plainSlip(d.totalCents)}Rs",
            color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 17.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 5.dp),
        )
        if (hasItems && d.biz.vatRegistered) {
            Text("excl. VAT : ${plainSlip(d.totalCents - d.vatCents)}Rs", color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, textAlign = TextAlign.Center)
        }
        DashRule()
        // ── tenders ─────────────────────────────────────────────────────────────
        if (d.onAccount) Text("1   ON ACCOUNT : ${plainSlip(d.totalCents)}Rs", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, modifier = Modifier.fillMaxWidth())
        else if (d.payments.size > 1) {
            // Grouped by method within a day, dated across days — mirrors ReceiptText.render
            // exactly (same helper), so the screen states the same tender story as paper.
            mu.carfection.pos.core.hardware.tenderRows(d.payments).forEach { r ->
                if (r.isReversal) {
                    Text("1   ${r.method} REVERSED : ${plainSlip(r.amountCents)}Rs", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, modifier = Modifier.fillMaxWidth())
                } else if (r.stamp != null) {
                    Text("${r.count}   ${r.method} ${r.stamp} : ${plainSlip(r.amountCents)}Rs", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, modifier = Modifier.fillMaxWidth())
                } else {
                    Text("${r.count}   ${r.method} : ${plainSlip(r.amountCents)}Rs", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, modifier = Modifier.fillMaxWidth())
                }
            }
        } else {
            Text("1   ${(d.payLabel ?: "PAID").uppercase()} : ${plainSlip(d.paidCents)}Rs", color = PaperInk, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, modifier = Modifier.fillMaxWidth())
        }
        // Change applies to the payment as a whole, regardless of how many tender rows made
        // it up — mirrors ReceiptText.render, so the screen and the printed slip agree.
        if (!d.onAccount && d.changeCents > 0) SlipRow("    Change :", plainSlip(d.changeCents))
        if (d.depositReceivedCents > 0) SlipRow("    DEPOSIT RECEIVED :", plainSlip(d.depositReceivedCents), strong = true)
        if (d.depositAgreedCents > 0) SlipRow("    DEPOSIT AGREED :", plainSlip(d.depositAgreedCents), strong = true)
        // A deposit is only half a story without the half still to pay.
        if (d.balanceDueCents > 0) SlipRow("    BALANCE DUE :", plainSlip(d.balanceDueCents), strong = true)
        // Points earned by this sale, and the running balance after it — only when the bill
        // actually names a customer. Mirrors ReceiptText.render word for word.
        if (d.pointsEarned != null && d.pointsBalanceAfter != null) {
            SlipRow("    Points earned :", "${d.pointsEarned} pts")
            SlipRow("    Points balance :", "${d.pointsBalanceAfter} pts")
        }
        DashRule()
        // ── tax breakdown ───────────────────────────────────────────────────────
        // Mirrors ReceiptText.render: a company that is not VAT-registered says so instead.
        if (hasItems && !d.biz.vatRegistered) {
            Text("VAT exempt", color = PaperInk, fontFamily = Mono, fontSize = 10.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            DashRule()
        } else if (hasItems) {
            val groups = d.vatGroups.ifEmpty {
                listOf(mu.carfection.pos.core.hardware.ReceiptVatGroup(d.vatRatePct.toDouble(), d.totalCents - d.vatCents, d.vatCents))
            }
            groups.forEach { g ->
                Text("${g.label} : ${plainSlip(g.vatCents)}Rs", color = PaperInk, fontFamily = Mono, fontSize = 10.sp, modifier = Modifier.fillMaxWidth())
                Text("excl. VAT = ${plainSlip(g.baseCents)}Rs / Incl. tax = ${plainSlip(g.inclCents)}Rs", color = PaperFaint, fontFamily = Mono, fontSize = 9.5.sp, modifier = Modifier.fillMaxWidth())
            }
            DashRule()
        }
        // ── fiscal footer ───────────────────────────────────────────────────────
        Text(d.footer, color = PaperInk, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 11.sp, lineHeight = 14.sp, textAlign = TextAlign.Center)
        d.duplicataNo?.let {
            Text("Duplicata $it" + (d.duplicataAt?.let { at -> " - $at" } ?: ""), color = PaperFaint, fontFamily = Mono, fontSize = 9.5.sp, textAlign = TextAlign.Center)
        }
        d.terminalNo?.let { Text("Appareil $it", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.sp, textAlign = TextAlign.Center) }
        d.biz.brn?.takeIf { it.isNotBlank() }?.let { Text("BRN : $it", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.sp, textAlign = TextAlign.Center) }
        d.biz.vatNo?.takeIf { it.isNotBlank() && d.biz.vatRegistered }?.let { Text("VAT number : ${it.removePrefix("VAT").trim()}", color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.sp, textAlign = TextAlign.Center) }
        Text(d.cashier, color = PaperFaint, fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 10.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = 10.dp))
        // barcode of the invoice number, captioned like the web card ("INV-0004 · 18072026")
        d.invoiceNo?.let { no ->
            Barcode128(no, Modifier.fillMaxWidth().height(44.dp))
            Text(d.codeLabel ?: no, color = PaperInk, fontFamily = Mono, fontSize = 10.sp, letterSpacing = 1.sp, modifier = Modifier.padding(top = 4.dp))
        }
    }
    // The web card's VOID stamp, same geometry — a dead invoice must read dead.
    if (d.voided) {
        Text(
            "VOID",
            color = Color(0xFFC8452F),
            fontFamily = Barlow,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 17.sp,
            letterSpacing = 2.sp,
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 92.dp, end = 20.dp)
                .graphicsLayer { rotationZ = -13f; alpha = 0.82f }
                .border(2.5.dp, Color(0xFFC8452F), RoundedCornerShape(6.dp))
                .padding(horizontal = 10.dp, vertical = 3.dp),
        )
    }
    }
}

@Composable
private fun SlipRow(label: String, value: String, strong: Boolean = false) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Text(label, color = if (strong) PaperInk else PaperFaint, fontFamily = Barlow, fontWeight = if (strong) FontWeight.SemiBold else FontWeight.Medium, fontSize = 11.5.sp, modifier = Modifier.weight(1f))
        Text(value, color = PaperInk, fontFamily = Mono, fontWeight = if (strong) FontWeight.Bold else FontWeight.Normal, fontSize = 11.sp)
    }
}

@Composable
private fun DashRule() {
    Canvas(Modifier.fillMaxWidth().height(1.dp).padding(vertical = 0.dp)) {
        val dash = 5f; val gap = 4f; var x = 0f
        while (x < size.width) { drawLine(PaperRule, Offset(x, 0f), Offset((x + dash).coerceAtMost(size.width), 0f), 1.5f); x += dash + gap }
    }
    Spacer(Modifier.height(7.dp))
}

/** Real Code128-B barcode of [data], drawn as bars (scannable; matches the till-slip look). */
@Composable
private fun Barcode128(data: String, modifier: Modifier = Modifier) {
    val widths = remember(data) { code128B(data) }
    Canvas(modifier) {
        val unit = size.width / widths.sum().toFloat()
        var x = 0f; var dark = true
        widths.forEach { w ->
            val bw = w * unit
            if (dark) drawRect(PaperInk, Offset(x, 0f), androidx.compose.ui.geometry.Size(bw, size.height))
            x += bw; dark = !dark
        }
    }
}

/** Code128-B bar/space widths (module counts) for an ASCII string. */
private fun code128B(input: String): List<Int> {
    val values = ArrayList<Int>()
    values += 104 // Start B
    var sum = 104; var pos = 1
    input.forEach { c ->
        val v = (c.code - 32).coerceIn(0, 94)
        values += v; sum += v * pos; pos++
    }
    values += sum % 103 // checksum
    values += 106 // stop
    val out = ArrayList<Int>()
    values.forEach { v -> CODE128_PATTERNS[v].forEach { out += it - '0' } }
    return out
}

/** Canonical Code128 module-width patterns, index 0..106 (Start B = 104, Stop = 106). */
private val CODE128_PATTERNS = listOf(
    "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
    "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
    "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
    "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
    "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
    "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
    "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
    "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
    "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
    "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
    "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
)
