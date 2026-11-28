package mu.carfection.pos.feature.intake

import androidx.compose.runtime.remember
import androidx.compose.material.icons.automirrored.outlined.List
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.outlined.Build
import androidx.compose.material.icons.outlined.CameraAlt
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Speed
import androidx.compose.material.icons.outlined.TireRepair
import androidx.compose.material.icons.outlined.TripOrigin
import androidx.compose.material.icons.outlined.VpnKey
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import mu.carfection.pos.core.catalog.TyreSizes
import mu.carfection.pos.core.data.IntakeItem
import mu.carfection.pos.core.money.formatMUR
import mu.carfection.pos.ui.FilledInput
import mu.carfection.pos.ui.LocalPhotoCapture
import mu.carfection.pos.ui.newCaptureFile
import mu.carfection.pos.ui.theme.Accent
import mu.carfection.pos.ui.theme.AccentInk
import mu.carfection.pos.ui.theme.AccentLine
import mu.carfection.pos.ui.theme.AccentSoft
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.CardBg
import mu.carfection.pos.ui.theme.Hairline
import mu.carfection.pos.ui.theme.Inset
import mu.carfection.pos.ui.theme.InsetAlt
import mu.carfection.pos.ui.theme.Mono
import mu.carfection.pos.ui.theme.Plate
import mu.carfection.pos.ui.theme.Success
import mu.carfection.pos.ui.theme.TextMuted
import mu.carfection.pos.ui.theme.TextPrimary
import mu.carfection.pos.ui.theme.TextSecondary
import mu.carfection.pos.ui.theme.Warning

private val TcPanelShape = RoundedCornerShape(18.dp)
private val TcDark = Color(0xFF17233D)
private val TcDarkInset = Color(0xFF142039)
private val TcDarkSoft = Color(0xFFFFFFFF).copy(alpha = 0.07f)
private val TcDarkLine = Color(0xFFFFFFFF).copy(alpha = 0.12f)
private val TcDarkMuted = Color(0xFFA9B5CC)
private val TcDarkFaint = Color(0xFF8FA0BA)
private val SheetShape = RoundedCornerShape(topStart = 28.dp, bottomStart = 28.dp)

@Composable
internal fun TyreIntakeScreen(
    state: IntakeState,
    viewModel: IntakeViewModel,
    onStartQuote: () -> Unit,
) {
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().imePadding().padding(horizontal = 18.dp, vertical = 15.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            IntakeHeading(state, viewModel)
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                // The quote is a rail down the right (owner, 2026-11-28): it builds as services are
                // ticked, and its total and "Start quotation" never scroll out of reach.
                if (maxWidth >= 1080.dp) {
                    Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Column(
                            Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                                verticalAlignment = Alignment.Top,
                            ) {
                                CustomerStep(state, viewModel, Modifier.weight(1f))
                                VehicleStep(state, viewModel, Modifier.weight(1f))
                            }
                            WorkRequestStep(state, viewModel, onStartQuote, quoteInline = false)
                            state.error?.let { IntakeError(it) }
                        }
                        QuoteCard(state, viewModel, onStartQuote, fill = true, modifier = Modifier.width(440.dp).fillMaxHeight())
                    }
                } else {
                    Column(
                        Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        CustomerStep(state, viewModel)
                        VehicleStep(state, viewModel)
                        WorkRequestStep(state, viewModel, onStartQuote, quoteInline = true)
                        state.error?.let { IntakeError(it) }
                    }
                }
            }
        }

        when {
            state.newCustOpen -> NewCustomerSideSheet(state, viewModel)
            state.addVehOpen -> NewVehicleSideSheet(state, viewModel)
        }
    }
}

@Composable
private fun IntakeHeading(state: IntakeState, vm: IntakeViewModel) {
    // One line, no subtitle: the whole intake has to fit the tablet without scrolling.
    Row(Modifier.fillMaxWidth().height(48.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
        Modifier.size(44.dp)
            .shadow(5.dp, RoundedCornerShape(16.dp), clip = false, ambientColor = Color(0x18101A24), spotColor = Color(0x28101A24))
            .background(CardBg, RoundedCornerShape(16.dp))
            .border(1.dp, Hairline, RoundedCornerShape(16.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.AutoMirrored.Outlined.Assignment, null, tint = Accent, modifier = Modifier.size(22.dp))
        }
        Spacer(Modifier.width(13.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Text(
                    "NEW VEHICLE INTAKE",
                    fontFamily = Barlow,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 27.sp,
                    color = TextPrimary,
                )
                StatusPill("WALK-IN", AccentSoft, Accent)
            }
        }
        val hasDraft = state.customer != null || state.query.isNotBlank() || state.picked.isNotEmpty()
        if (hasDraft) {
            Box(
                Modifier.height(44.dp).background(CardBg, RoundedCornerShape(12.dp))
                    .border(1.dp, Hairline, RoundedCornerShape(11.dp))
                    .clickable { vm.reset() }.padding(horizontal = 13.dp),
                contentAlignment = Alignment.Center,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Filled.Close, null, tint = TextSecondary, modifier = Modifier.size(15.dp))
                    Text("Clear intake", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = TextSecondary)
                }
            }
        }
    }
}

@Composable
private fun CustomerStep(s: IntakeState, vm: IntakeViewModel, modifier: Modifier = Modifier) {
    TcPanel(modifier) {
        PanelHeader(1, "Customer", "Who are we checking in?", Icons.Outlined.Person) {
            s.customer?.let { StatusPill("MATCHED", Color(0xFFEAF8F1), Success) }
        }
        if (s.customer != null) {
            SelectedCustomer(s, vm)
        } else {
            Row(
                Modifier.fillMaxWidth().height(52.dp).background(InsetAlt, RoundedCornerShape(14.dp)).padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Segment(
                    "Existing",
                    selected = !s.newCustOpen,
                    icon = Icons.Outlined.History,
                    modifier = Modifier.weight(1f),
                ) { if (s.newCustOpen) vm.toggleNewCust() }
                Segment(
                    "New customer",
                    selected = s.newCustOpen,
                    icon = Icons.Outlined.Person,
                    modifier = Modifier.weight(1f),
                ) { if (!s.newCustOpen) vm.toggleNewCust() }
            }
            FilledInput(
                value = s.query,
                onValueChange = vm::setQuery,
                placeholder = if (s.searching) "Searching…" else "Search name, phone or plate…",
                modifier = Modifier.fillMaxWidth(),
                height = 52.dp,
                radius = 12.dp,
                bg = Inset,
                leadingSearch = true,
                fontSize = 15.sp,
            )
            if (s.results.isEmpty() && s.query.trim().length >= 2 && !s.searching) {
                EmptyInline("No customer found. Add a new customer or refine the search.")
            } else {
                s.results.take(3).forEach { customer ->
                    Row(
                        Modifier.fillMaxWidth().background(Color(0xFFF7F9FC), RoundedCornerShape(12.dp))
                            .border(1.dp, Hairline, RoundedCornerShape(12.dp))
                            .clickable { vm.pickCustomer(customer) }
                            .padding(horizontal = 12.dp, vertical = 11.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(11.dp),
                    ) {
                        Avatar(customer.name)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(customer.name, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(customer.phone ?: "No phone on file", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextMuted)
                        }
                        Text("Choose", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = Accent)
                    }
                }
            }
        }
    }
}

@Composable
private fun SelectedCustomer(s: IntakeState, vm: IntakeViewModel) {
    val customer = s.customer ?: return
    Row(
        Modifier.fillMaxWidth().background(AccentSoft, RoundedCornerShape(14.dp))
            .border(1.dp, AccentLine, RoundedCornerShape(14.dp))
            .padding(13.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        Avatar(customer.name, size = 44.dp, large = true)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(customer.name, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Icon(Icons.Outlined.Phone, null, tint = TextMuted, modifier = Modifier.size(13.dp))
                Text(customer.phone ?: "No phone", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextSecondary)
            }
        }
        Box(
            Modifier.height(44.dp).background(CardBg, RoundedCornerShape(12.dp))
                .border(1.dp, Hairline, RoundedCornerShape(12.dp))
                .clickable { vm.clearCustomer() }.padding(horizontal = 10.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text("Change", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = Accent)
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        StatusPill("Existing customer", InsetAlt, TextSecondary)
        s.vehicles.size.takeIf { it > 0 }?.let {
            StatusPill("$it vehicle${if (it == 1) "" else "s"} on file", InsetAlt, TextSecondary)
        }
    }
}

@Composable
private fun NewCustomerSideSheet(s: IntakeState, vm: IntakeViewModel) {
    IntakeSideSheet(
        title = "NEW CUSTOMER",
        subtitle = "Add the contact without losing the current intake.",
        icon = Icons.Outlined.Person,
        busy = s.busy,
        onDismiss = vm::toggleNewCust,
        content = {
            NewCustomerFormBody(s, vm)
            s.error?.let { IntakeError(it) }
        },
        actions = {
            SecondaryAction("Cancel", Modifier.weight(1f), h = 56.dp) { if (!s.busy) vm.toggleNewCust() }
            PrimaryAction(
                if (s.busy) "Checking customer…" else "Save customer",
                Modifier.weight(1.55f),
                h = 56.dp,
                enabled = !s.busy,
            ) { vm.saveNewCustomer() }
        },
    )
}

@Composable
private fun NewVehicleSideSheet(s: IntakeState, vm: IntakeViewModel) {
    IntakeSideSheet(
        title = "NEW VEHICLE",
        subtitle = "Add the incoming vehicle without moving the intake cards.",
        icon = Icons.Outlined.DirectionsCar,
        busy = s.busy,
        onDismiss = vm::toggleAddVeh,
        content = {
            NewVehicleFormBody(s, vm)
            s.error?.let { IntakeError(it) }
        },
        actions = {
            SecondaryAction("Cancel", Modifier.weight(1f), h = 56.dp) { if (!s.busy) vm.toggleAddVeh() }
            PrimaryAction(
                if (s.busy) "Saving vehicle…" else "Save vehicle",
                Modifier.weight(1.55f),
                h = 56.dp,
                enabled = !s.busy && s.nvPlate.isNotBlank(),
            ) { vm.saveVehicle(singleSelection = true) }
        },
    )
}

@Composable
private fun IntakeSideSheet(
    title: String,
    subtitle: String,
    icon: ImageVector,
    busy: Boolean,
    onDismiss: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
    actions: @Composable RowScope.() -> Unit,
) {
    Dialog(
        onDismissRequest = { if (!busy) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnBackPress = !busy, dismissOnClickOutside = !busy),
    ) {
        Box(
            Modifier.fillMaxSize().imePadding().background(Color(0x9E0C1424)).clickable(enabled = !busy) { onDismiss() },
            contentAlignment = Alignment.Center,
        ) {
            BoxWithConstraints(
                Modifier.fillMaxSize().navigationBarsPadding().padding(start = 16.dp, top = 18.dp, end = 18.dp, bottom = 18.dp),
                contentAlignment = Alignment.CenterEnd,
            ) {
                val sheetFraction = if (maxWidth >= 760.dp) 0.44f else 0.92f
                Column(
                    Modifier.fillMaxHeight().fillMaxWidth(sheetFraction).widthIn(max = 620.dp)
                        .shadow(28.dp, SheetShape, clip = false, ambientColor = Color(0x66101A24), spotColor = Color(0x88101A24))
                        .clip(SheetShape)
                        .background(CardBg)
                        .clickable(onClick = {}),
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(start = 28.dp, top = 26.dp, end = 24.dp, bottom = 22.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            Modifier.size(52.dp).background(AccentSoft, RoundedCornerShape(16.dp)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(icon, null, tint = Accent, modifier = Modifier.size(26.dp))
                        }
                        Spacer(Modifier.width(15.dp))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(title, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, color = TextPrimary)
                            Text(subtitle, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = TextMuted)
                        }
                        Box(
                            Modifier.size(48.dp).background(Inset, RoundedCornerShape(14.dp))
                                .clickable(enabled = !busy, onClick = onDismiss),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Filled.Close, "Close", tint = TextSecondary, modifier = Modifier.size(21.dp))
                        }
                    }
                    Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
                    Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                            .padding(horizontal = 28.dp, vertical = 24.dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                    ) {
                        content()
                    }
                    Box(Modifier.height(1.dp).fillMaxWidth().background(Hairline))
                    Row(
                        Modifier.fillMaxWidth().background(Color(0xFFF8FAFC))
                            .padding(horizontal = 28.dp, vertical = 22.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        actions()
                    }
                }
            }
        }
    }
}

@Composable
private fun NewCustomerFormBody(s: IntakeState, vm: IntakeViewModel) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(
            Modifier.fillMaxWidth().height(54.dp).background(InsetAlt, RoundedCornerShape(14.dp)).padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Segment("Individual", !s.nIsCompany, modifier = Modifier.weight(1f)) { vm.setNIsCompany(false) }
            Segment("Business", s.nIsCompany, modifier = Modifier.weight(1f)) { vm.setNIsCompany(true) }
        }
        TyreField("FULL NAME", s.nName, vm::setNName, if (s.nIsCompany) "Company name" else "Customer name")
        TyreField("MOBILE", s.nPhone, vm::setNPhone, "5xxx xxxx", keyboard = KeyboardType.Phone)
        // Email for everyone, not only a business: it prefills the quote and the invoice
        // when they are sent by email. Enter on it saves an individual, as Mobile used to.
        TyreField(
            "EMAIL", s.nEmail, vm::setNEmail, if (s.nIsCompany) "accounts@example.mu" else "Optional", keyboard = KeyboardType.Email,
            onSubmit = if (s.nIsCompany) null else ({ if (!s.busy) vm.saveNewCustomer() }),
        )
        if (s.nIsCompany) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                TyreField("BRN", s.nBrn, vm::setNBrn, "BRN", Modifier.weight(1f))
                TyreField("VAT", s.nVat, vm::setNVat, "VAT no.", Modifier.weight(1f))
            }
            TyreField("ADDRESS", s.nAddress, vm::setNAddress, "Business address", onSubmit = { if (!s.busy) vm.saveNewCustomer() })
        }
        s.existingCustomer?.let { existing ->
            Column(
                Modifier.fillMaxWidth().background(AccentSoft, RoundedCornerShape(14.dp))
                    .border(1.dp, AccentLine, RoundedCornerShape(14.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                Text("ALREADY ON FILE", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, color = Accent)
                Text(existing.name, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, color = TextPrimary)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryAction("Different person", Modifier.weight(1f)) { vm.createAnyway() }
                    PrimaryAction("Use this customer", Modifier.weight(1.35f), enabled = !s.busy) { vm.useExistingCustomer() }
                }
            }
        }
    }
}

@Composable
private fun NewVehicleFormBody(s: IntakeState, vm: IntakeViewModel) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        val saveVehicle = { if (!s.busy && s.nvPlate.isNotBlank()) vm.saveVehicle(singleSelection = true) }
        // The customer may be filling this in themselves (owner, 2026-11-28): make comes
        // before model, and both offer taps as they type, so "Toyota" lists Vitz, Yaris
        // Cross, Corolla Cross… Anything typed is still kept as typed.
        var pickList by rememberSaveable { mutableStateOf<String?>(null) }
        TyreField("REGISTRATION", s.nvPlate, vm::setNvPlate, "2087 JL 25", caps = true)
        TyreField(
            "MAKE", s.nvMake, vm::setNvMake, "Toyota",
            onPick = { pickList = "Make" },
            suggestions = suggestMakes(s.nvMake),
            onSuggestion = { vm.setNvMake(it) },
        )
        TyreField(
            "MODEL / YEAR", s.nvModel, vm::setNvModel, if (modelsFor(s.nvMake).isNotEmpty()) "${modelsFor(s.nvMake).first()} · 2020" else "Yaris · 2020",
            onPick = if (modelsFor(s.nvMake).isNotEmpty()) ({ pickList = "Model" }) else null,
            suggestions = suggestModels(s.nvMake, s.nvModel),
            onSuggestion = { vm.setNvModel(it) },
        )
        TyreField("COLOUR", s.nvColour, vm::setNvColour, "Silver", onPick = { pickList = "Colour" })
        TyreField("BODY TYPE", s.nvCategory, vm::setNvCategory, "Sedan, SUV…", onSubmit = saveVehicle, onPick = { pickList = "Body type" })
        pickList?.let { which ->
            val (options, current, set) = when (which) {
                "Make" -> Triple(VEHICLE_MAKES, s.nvMake, vm::setNvMake)
                "Model" -> Triple(modelsFor(s.nvMake), s.nvModel, vm::setNvModel)
                "Colour" -> Triple(VEHICLE_COLORS, s.nvColour, vm::setNvColour)
                else -> Triple(VEHICLE_CATEGORIES, s.nvCategory, vm::setNvCategory)
            }
            PresetPicker(which, options, multi = false, isSelected = { it.equals(current, true) }, onDismiss = { pickList = null }) { set(it) }
        }
        s.plateTaken?.let { holder ->
            Column(
                Modifier.fillMaxWidth().background(AccentSoft, RoundedCornerShape(14.dp))
                    .border(1.dp, AccentLine, RoundedCornerShape(14.dp)).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(11.dp),
            ) {
                Text("THIS PLATE IS ALREADY REGISTERED", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, color = Accent)
                Text("${holder.vehicle.plate} · ${holder.customer.name}", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = TextPrimary)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    SecondaryAction("Cancel", Modifier.weight(1f)) { vm.dismissPlateTaken() }
                    PrimaryAction("Use registered car", Modifier.weight(1.55f), enabled = !s.busy) { vm.usePlateHolder() }
                }
            }
        }
    }
}

@Composable
private fun VehicleStep(s: IntakeState, vm: IntakeViewModel, modifier: Modifier = Modifier) {
    TcPanel(modifier.alpha(if (s.customer == null) 0.58f else 1f)) {
        PanelHeader(2, "Vehicle", "Verify the vehicle details", Icons.Outlined.DirectionsCar) {
            if (s.customer != null && !s.addVehOpen) {
                CompactAction("+ Add vehicle") { vm.toggleAddVeh() }
            }
        }
        if (s.customer == null) {
            EmptyInline("Select a customer first. Their saved vehicles will appear here.")
        } else {
            if (s.vehicles.isEmpty() && !s.addVehOpen) {
                EmptyInline("No vehicles on file yet. Add the incoming vehicle.")
            }
            s.vehicles.forEach { vehicle ->
                val selected = s.picked.any { it.id == vehicle.id }
                Row(
                    Modifier.fillMaxWidth().background(if (selected) AccentSoft else Inset, RoundedCornerShape(13.dp))
                        .border(if (selected) 1.5.dp else 1.dp, if (selected) AccentLine else Hairline, RoundedCornerShape(13.dp))
                        .clickable { vm.toggleTyreVehicle(vehicle) }
                        .padding(11.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CheckBox(selected)
                    Box(Modifier.background(Plate, RoundedCornerShape(5.dp)).padding(horizontal = 8.dp, vertical = 4.dp)) {
                        Text(vehicle.plate, fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = Color(0xFF151208))
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(listOfNotNull(vehicle.make, vehicle.model).joinToString(" ").ifBlank { "Vehicle" }, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        vehicle.colour?.let { Text(it, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextMuted) }
                    }
                }
            }
            if (!s.addVehOpen && s.picked.isNotEmpty()) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    TyreField(
                        "ODOMETER",
                        s.odometer,
                        vm::setOdometer,
                        "84,320",
                        Modifier.weight(1f),
                        keyboard = KeyboardType.Number,
                    )
                    VehiclePhotoAction(s, vm, Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun VehiclePhotoAction(s: IntakeState, vm: IntakeViewModel, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val capture = LocalPhotoCapture.current
    fun launch() {
        val launcher = capture ?: return
        val (file, uri) = newCaptureFile(context)
        vm.beginCapture(file)
        launcher.launch(uri)
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) launch()
    }
    val enabled = s.vehicle != null && !s.photoUploading
    Column(modifier, verticalArrangement = Arrangement.spacedBy(7.dp)) {
        FieldLabel("CONDITION PHOTO")
        Box(
            Modifier.fillMaxWidth().height(52.dp).background(CardBg, RoundedCornerShape(13.dp))
                .border(1.dp, Hairline, RoundedCornerShape(13.dp))
                .alpha(if (enabled) 1f else 0.5f)
                .clickable(enabled = enabled) {
                    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) launch()
                    else permission.launch(Manifest.permission.CAMERA)
                }
                .padding(horizontal = 14.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Icon(Icons.Outlined.CameraAlt, null, tint = Accent, modifier = Modifier.size(17.dp))
                Text(
                    when {
                        s.photoUploading -> "Uploading…"
                        s.photoPaths.isNotEmpty() -> "${s.photoPaths.size} photo${if (s.photoPaths.size == 1) "" else "s"} added"
                        else -> "Add optional photo"
                    },
                    fontFamily = Barlow,
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp,
                    color = TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun WorkRequestStep(s: IntakeState, vm: IntakeViewModel, onStartQuote: () -> Unit, quoteInline: Boolean) {
    // Redesigned 2026-11-28 (owner): the panel's job is the quote. What the car needs on the
    // left, the quote building itself on the right, ending in the one move forward.
    TcPanel(Modifier.fillMaxWidth()) {
        PanelHeader(3, "Work requested", if (quoteInline) "Tick what the car needs. The quote builds below." else "Tick what the car needs. The quote builds on the right.", Icons.Outlined.Build)
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            if (!quoteInline) {
                WorkColumn(s, vm, Modifier.fillMaxWidth())
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(18.dp)) {
                    WorkColumn(s, vm, Modifier.fillMaxWidth())
                    QuoteCard(s, vm, onStartQuote, fill = false, modifier = Modifier.fillMaxWidth())
                }
            }
        }
        if (s.itemPickerOpen) ItemPicker(s, vm)
    }
}

private val MAIN_SERVICES = listOf(
    Triple(TyreIntakeService.REPLACEMENT, Icons.Outlined.TireRepair, "Fit / change tyres"),
    Triple(TyreIntakeService.PUNCTURE, Icons.Outlined.TripOrigin, "Inspect & repair"),
    Triple(TyreIntakeService.BALANCING, Icons.Outlined.Speed, "Vibration check"),
    Triple(TyreIntakeService.ALIGNMENT, Icons.Outlined.Build, "Steering / wear"),
)

@Composable
private fun WorkColumn(s: IntakeState, vm: IntakeViewModel, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(16.dp)) {
        // The two yes/no facts of the visit, top left (owner, 2026-11-28; the concern box went).
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ToggleChip("Urgent", Icons.Outlined.Schedule, s.priority == IntakePriority.URGENT, Warning) {
                vm.setPriority(if (s.priority == IntakePriority.URGENT) IntakePriority.NORMAL else IntakePriority.URGENT)
            }
            ToggleChip("Keys received", Icons.Outlined.VpnKey, s.keysReceived, Accent) { vm.toggleKeysReceived() }
        }

        // The four main services, two by two, each with the price it adds to the quote.
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            MAIN_SERVICES.chunked(2).forEach { pair ->
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    pair.forEach { (service, icon, caption) ->
                        ServiceTile(
                            service, icon, caption,
                            selected = service in s.tyreServices,
                            price = servicePriceLabel(s, service),
                            modifier = Modifier.weight(1f).fillMaxHeight(),
                        ) { vm.toggleTyreService(service) }
                    }
                }
            }
        }

        // The tyres: size, which wheels, how many.
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Bottom) {
            var pickSize by rememberSaveable { mutableStateOf(false) }
            TyreField("TYRE SIZE", s.tyreSize, vm::setTyreSize, "185/65 R14", Modifier.weight(1f), caps = true, onPick = { pickSize = true })
            if (pickSize) {
                PresetPicker(
                    title = "Tyre size",
                    options = COMMON_TYRE_SIZES,
                    multi = false,
                    isSelected = { it.equals(s.tyreSize.trim(), ignoreCase = true) },
                    onDismiss = { pickSize = false },
                ) { vm.setTyreSize(it) }
            }
            Column(Modifier.weight(1.1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                FieldLabel("WHEELS")
                Row(Modifier.fillMaxWidth().height(52.dp).background(Inset, RoundedCornerShape(12.dp)).padding(3.dp)) {
                    WheelPosition.entries.forEach { position ->
                        WheelChoice(position, position == s.wheelPosition, Modifier.weight(1f)) { vm.setWheelPosition(position) }
                    }
                }
            }
            Column(Modifier.width(140.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                FieldLabel("TYRES")
                Row(
                    Modifier.fillMaxWidth().height(52.dp).background(Inset, RoundedCornerShape(12.dp)).padding(horizontal = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    IconButton(Icons.Outlined.Remove, "Fewer tyres", enabled = s.tyreQuantity > 1) { vm.changeTyreQuantity(-1) }
                    Text(s.tyreQuantity.toString(), fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = TextPrimary)
                    IconButton(Icons.Outlined.Add, "More tyres", filled = true, enabled = s.tyreQuantity < 8) { vm.changeTyreQuantity(1) }
                }
            }
        }

    }
}

/** "Rs 150.00 / tyre" under a main service, or null when the catalogue has no price for it. */
private fun servicePriceLabel(s: IntakeState, service: TyreIntakeService): String? {
    val p = serviceProductFor(service, s.products) ?: return null
    val unit = formatMUR(intakeUnitCents(p, s.pricing))
    return if (isPerWheel(p)) "$unit / ${if (service == TyreIntakeService.BALANCING) "wheel" else "tyre"}" else unit
}

/** A small on/off pill: Urgent, Keys received. */
@Composable
private fun ToggleChip(label: String, icon: ImageVector, on: Boolean, tint: Color, onClick: () -> Unit) {
    Row(
        Modifier.height(36.dp).clip(RoundedCornerShape(999.dp))
            .background(if (on) tint.copy(alpha = .14f) else CardBg)
            .border(1.dp, if (on) tint.copy(alpha = .55f) else Hairline, RoundedCornerShape(999.dp))
            .clickable(onClick = onClick).padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Icon(if (on) Icons.Filled.Check else icon, null, tint = if (on) tint else TextMuted, modifier = Modifier.size(15.dp))
        Text(label, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = if (on) tint else TextSecondary, maxLines = 1)
    }
}

@Composable
private fun ServiceTile(
    service: TyreIntakeService,
    icon: ImageVector,
    caption: String,
    selected: Boolean,
    price: String?,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    // Name across the top with the tick beside it; what it is and the price it adds below,
    // so a long name never has to share its line with the price.
    Row(
        modifier.heightIn(min = 68.dp).clip(RoundedCornerShape(16.dp))
            .background(if (selected) AccentSoft else mu.carfection.pos.ui.theme.Tile)
            .border(if (selected) 1.5.dp else 1.dp, if (selected) Accent else Hairline, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            Modifier.size(42.dp).background(if (selected) Accent else CardBg, RoundedCornerShape(12.dp))
                .border(if (selected) 0.dp else 1.dp, if (selected) Color.Transparent else Hairline, RoundedCornerShape(12.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, null, tint = if (selected) AccentInk else Accent, modifier = Modifier.size(21.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(service.label, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = TextPrimary, maxLines = 2, lineHeight = 19.sp, modifier = Modifier.weight(1f))
                CheckBox(selected, size = 22.dp)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(caption, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text(
                    price ?: "Price on quote",
                    fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 13.sp,
                    color = if (price != null) (if (selected) Accent else TextSecondary) else TextMuted, maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun TcPanel(modifier: Modifier = Modifier, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth()
            .shadow(4.dp, TcPanelShape, clip = false, ambientColor = Color(0x12101A24), spotColor = Color(0x20101A24))
            .background(CardBg, TcPanelShape)
            .border(1.dp, Hairline, TcPanelShape)
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

@Composable
private fun PanelHeader(step: Int, title: String, caption: String, icon: ImageVector, trailing: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(38.dp).background(AccentSoft, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = Accent, modifier = Modifier.size(20.dp))
        }
        Spacer(Modifier.width(9.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Text("$step".padStart(2, '0'), fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = Accent)
                Text(title, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, color = TextPrimary)
            }
            Text(caption, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextMuted)
        }
        trailing()
    }
}

@Composable
private fun TyreField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    keyboard: KeyboardType = KeyboardType.Text,
    caps: Boolean = false,
    onSubmit: (() -> Unit)? = null,
    onPick: (() -> Unit)? = null,
    suggestions: List<String> = emptyList(),
    onSuggestion: (String) -> Unit = {},
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        FieldLabel(label)
        FilledInput(
            value = value,
            onValueChange = onValueChange,
            placeholder = placeholder,
            modifier = Modifier.fillMaxWidth(),
            height = 52.dp,
            radius = 12.dp,
            bg = CardBg,
            fontSize = 15.sp,
            keyboardOptions = KeyboardOptions(
                keyboardType = keyboard,
                capitalization = if (caps) KeyboardCapitalization.Characters else KeyboardCapitalization.Words,
            ),
            onSubmit = onSubmit,
            trailing = onPick?.let { { PickIcon(it) } },
        )
        // Tap-to-fill suggestions under the box (make → models), one scrollable row.
        if (suggestions.isNotEmpty()) {
            // A tap fills the box and moves on to the next one (make → model → colour), so the
            // cursor is never left mid-word and the customer is walked through the form.
            val focus = androidx.compose.ui.platform.LocalFocusManager.current
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 3.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                suggestions.forEach { option ->
                    Box(
                        Modifier.height(40.dp).clip(RoundedCornerShape(999.dp)).background(AccentSoft)
                            .border(1.dp, AccentLine, RoundedCornerShape(999.dp))
                            .clickable { onSuggestion(option); focus.moveFocus(androidx.compose.ui.focus.FocusDirection.Next) }.padding(horizontal = 15.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(option, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = Accent, maxLines = 1, softWrap = false)
                    }
                }
            }
        }
    }
}

/** Small list icon inside a box: opens the preset picker for that box. */
@Composable
private fun PickIcon(onClick: () -> Unit) {
    Box(
        Modifier.size(40.dp).clip(RoundedCornerShape(10.dp)).background(AccentSoft).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(Icons.AutoMirrored.Outlined.List, contentDescription = "Choose from list", tint = Accent, modifier = Modifier.size(22.dp))
    }
}

/**
 * A small modal of preset answers. Single choice closes on tap; multi choice toggles and
 * closes with Done. Free typing in the box still works — this only saves keystrokes.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PresetPicker(
    title: String,
    options: List<String>,
    multi: Boolean,
    isSelected: (String) -> Boolean,
    onDismiss: () -> Unit,
    onPick: (String) -> Unit,
) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(
            Modifier.fillMaxSize().background(Color(0x9E0C1424)).clickable { onDismiss() }.padding(24.dp),
            contentAlignment = Alignment.Center,
        ) {
        Column(
            Modifier.widthIn(max = 560.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(CardBg)
                .clickable(enabled = false) {}.verticalScroll(rememberScrollState()).padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp, color = TextPrimary, modifier = Modifier.weight(1f))
                if (multi) Text("Tap all that apply", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextMuted)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                options.forEach { option ->
                    val on = isSelected(option)
                    Box(
                        Modifier.heightIn(min = 50.dp).clip(RoundedCornerShape(12.dp))
                            .background(if (on) Accent else Inset)
                            .border(1.dp, if (on) Accent else Hairline, RoundedCornerShape(12.dp))
                            .clickable { onPick(option); if (!multi) onDismiss() }
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(option, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = if (on) Color.White else TextPrimary)
                    }
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                PrimaryAction(if (multi) "Done" else "Close", Modifier.width(160.dp), h = 52.dp) { onDismiss() }
            }
        }
        }
    }
}

/** Common passenger sizes in Mauritius — one tap fills the size box. */
private val COMMON_TYRE_SIZES = listOf(
    "175/65 R14", "185/65 R14", "185/65 R15", "195/65 R15", "205/55 R16", "215/60 R16",
    "205/65 R16", "215/55 R17", "225/45 R17", "225/65 R17", "265/65 R17", "245/70 R16",
)

@Composable
private fun Segment(label: String, selected: Boolean, icon: ImageVector? = null, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier.fillMaxHeight()
            .shadow(if (selected) 2.dp else 0.dp, RoundedCornerShape(10.dp), clip = false, ambientColor = Color(0x14101A24), spotColor = Color(0x1F101A24))
            .background(if (selected) CardBg else Color.Transparent, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            icon?.let {
                Icon(it, null, tint = if (selected) Accent else TextMuted, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
            }
            Text(
                label,
                fontFamily = Barlow,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 13.sp,
                lineHeight = 16.sp,
                textAlign = TextAlign.Center,
                color = if (selected) Accent else TextMuted,
            )
        }
    }
}

@Composable
private fun WheelChoice(label: String, selected: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier.fillMaxHeight()
            .shadow(if (selected) 3.dp else 0.dp, RoundedCornerShape(10.dp), clip = false, ambientColor = Color(0x24101A24), spotColor = Color(0x33101A24))
            .background(if (selected) Accent else Color.Transparent, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            label,
            fontFamily = Barlow,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 12.sp,
            lineHeight = 14.sp,
            textAlign = TextAlign.Center,
            color = if (selected) AccentInk else TextSecondary,
            maxLines = 1,
        )
    }
}

@Composable
private fun WheelChoice(position: WheelPosition, selected: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    WheelChoice(if (position == WheelPosition.ALL) "All 4" else position.label, selected, modifier, onClick)
}

@Composable
private fun CheckBox(selected: Boolean, size: Dp = 20.dp) {
    Box(
        Modifier.size(size).background(if (selected) Accent else CardBg, RoundedCornerShape(6.dp))
            .border(if (selected) 0.dp else 1.2.dp, if (selected) Color.Transparent else Color(0xFFB7C0CC), RoundedCornerShape(6.dp)),
        contentAlignment = Alignment.Center,
    ) {
        if (selected) Icon(Icons.Filled.Check, null, tint = AccentInk, modifier = Modifier.size(size * 0.58f))
    }
}

@Composable
private fun IconButton(icon: ImageVector, description: String, filled: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    Box(
        Modifier.size(40.dp).background(if (filled) Accent else CardBg, RoundedCornerShape(11.dp))
            .border(if (filled) 0.dp else 1.dp, if (filled) Color.Transparent else Hairline, RoundedCornerShape(11.dp))
            .alpha(if (enabled) 1f else 0.45f).clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, description, tint = if (filled) AccentInk else TextSecondary, modifier = Modifier.size(14.dp))
    }
}

@Composable
private fun CompactAction(text: String, onClick: () -> Unit) {
    Box(
        Modifier.height(44.dp).background(AccentSoft, RoundedCornerShape(11.dp)).clickable(onClick = onClick).padding(horizontal = 14.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, lineHeight = 14.sp, textAlign = TextAlign.Center, color = Accent)
    }
}

@Composable
private fun PrimaryAction(text: String, modifier: Modifier = Modifier, h: Dp = 48.dp, enabled: Boolean = true, onClick: () -> Unit) {
    Box(
        modifier.height(h)
            .shadow(if (enabled) 5.dp else 0.dp, RoundedCornerShape(13.dp), clip = false, ambientColor = Color(0x202B8CFF), spotColor = Color(0x382B8CFF))
            .background(if (enabled) Accent else InsetAlt, RoundedCornerShape(13.dp))
            .padding(horizontal = 18.dp)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, lineHeight = 17.sp, textAlign = TextAlign.Center, color = if (enabled) AccentInk else TextMuted)
    }
}

@Composable
private fun SecondaryAction(text: String, modifier: Modifier = Modifier, h: Dp = 48.dp, onClick: () -> Unit) {
    Box(
        modifier.height(h).background(CardBg, RoundedCornerShape(13.dp))
            .border(1.dp, Hairline, RoundedCornerShape(13.dp))
            .padding(horizontal = 18.dp)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, lineHeight = 17.sp, textAlign = TextAlign.Center, color = TextSecondary)
    }
}

@Composable
private fun StatusPill(text: String, bg: Color, ink: Color, border: Boolean = true) {
    Box(
        Modifier.height(30.dp).background(bg, RoundedCornerShape(9.dp))
            .then(if (border) Modifier.border(1.dp, ink.copy(alpha = 0.14f), RoundedCornerShape(9.dp)) else Modifier)
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text,
            fontFamily = Barlow,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 11.5.sp,
            lineHeight = 14.sp,
            letterSpacing = 0.25.sp,
            textAlign = TextAlign.Center,
            color = ink,
        )
    }
}

@Composable
private fun Avatar(name: String, size: Dp = 38.dp, large: Boolean = false, dark: Boolean = false) {
    Box(
        Modifier.size(size).background(if (dark) Color(0xFFE4EEFF) else AccentSoft, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(name.trim().take(1).uppercase().ifBlank { "?" }, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = if (large) 16.sp else 14.sp, textAlign = TextAlign.Center, color = if (dark) Color(0xFF1769E8) else Accent)
    }
}

@Composable
private fun FieldLabel(text: String) {
    Text(text, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 11.5.sp, lineHeight = 14.sp, letterSpacing = 0.5.sp, color = TextMuted)
}

@Composable
private fun DarkLabel(text: String) {
    Text(text, fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 11.5.sp, lineHeight = 14.sp, letterSpacing = 0.7.sp, color = TcDarkFaint)
}

@Composable
private fun EmptyInline(text: String) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).background(Inset, RoundedCornerShape(11.dp)).padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, lineHeight = 18.sp, color = TextMuted)
    }
}

@Composable
private fun IntakeError(message: String) {
    Row(
        Modifier.fillMaxWidth().background(Color(0xFFFFF0F1), RoundedCornerShape(12.dp))
            .border(1.dp, Color(0x4DD63A3A), RoundedCornerShape(12.dp)).padding(horizontal = 13.dp, vertical = 11.dp),
    ) {
        Text(message, fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, lineHeight = 18.sp, color = Color(0xFFB42339))
    }
}

private fun summaryMissing(s: IntakeState): String = when {
    s.customer == null -> "Select a customer to continue."
    s.picked.isEmpty() -> "Select a vehicle to continue."
    s.tyreServices.isEmpty() -> "Select at least one requested service."
    TyreIntakeService.REPLACEMENT in s.tyreServices && s.tyreSize.isBlank() -> "Enter the tyre size."
    else -> "Complete the intake details."
}

// ─── The visit's quote, priced at intake (owner, 2026-11-28) ──────────────────────────────

/**
 * The quote as it builds: "Add tyres or services" at the top, the lines, the total, and
 * "Start quotation" at the bottom, where the work ends. The quote opens already carrying
 * these lines; staff can still change any of them there.
 */
@Composable
private fun QuoteCard(s: IntakeState, vm: IntakeViewModel, onStartQuote: () -> Unit, fill: Boolean, modifier: Modifier = Modifier) {
    val rows = s.rows
    // Each priced row as its own line, by the same rules the quote uses.
    val priced = remember(rows, s.pricing, s.products) {
        val lines = intakeQuoteLines(rows.mapNotNull { r -> r.product?.let { IntakeItem(it.id, r.qty) } }, s.products, s.pricing)
        val t = intakeTotals(lines, s.products, s.pricing.companies)
        t.lineExclCents.indices.map { t.lineExclCents[it] + t.lineVatCents[it] } to t.totalCents
    }
    val needsTyre = TyreIntakeService.REPLACEMENT in s.tyreServices && rows.none { it.product != null && it.product.kind != "service" }
    Column(
        modifier.shadow(4.dp, RoundedCornerShape(20.dp), clip = false, ambientColor = Color(0x12101A24), spotColor = Color(0x1E101A24))
            .clip(RoundedCornerShape(20.dp)).background(CardBg).border(1.dp, Hairline, RoundedCornerShape(20.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("QUOTE", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, letterSpacing = 1.2.sp, color = TextPrimary)
                Text(
                    if (rows.isEmpty()) "Nothing added yet" else "${rows.size} item${if (rows.size == 1) "" else "s"}",
                    fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextMuted,
                )
            }
            Row(
                Modifier.height(44.dp).clip(RoundedCornerShape(12.dp)).background(CardBg)
                    .border(1.dp, AccentLine, RoundedCornerShape(12.dp))
                    .clickable { vm.openItemPicker(tyres = TyreIntakeService.REPLACEMENT in s.tyreServices || s.tyreServices.isEmpty()) }
                    .padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Icon(Icons.Outlined.Add, null, tint = Accent, modifier = Modifier.size(18.dp))
                Text("Add tyres or services", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = Accent, maxLines = 1, softWrap = false)
            }
        }

        Box(Modifier.fillMaxWidth().then(if (fill) Modifier.weight(1f) else Modifier)) {
        Column(
            Modifier.fillMaxWidth()
                .clip(RoundedCornerShape(14.dp)).background(mu.carfection.pos.ui.theme.Tile)
                .border(1.dp, Hairline, RoundedCornerShape(14.dp))
                .then(if (fill) Modifier.verticalScroll(rememberScrollState()) else Modifier),
        ) {
            if (rows.isEmpty() && !needsTyre) {
                Column(
                    Modifier.fillMaxWidth().padding(vertical = 22.dp, horizontal = 16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(Icons.AutoMirrored.Outlined.Assignment, null, tint = TextMuted, modifier = Modifier.size(26.dp))
                    Text(
                        "Tick a service or add tyres, and the quote fills in here.",
                        fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = TextMuted, textAlign = TextAlign.Center,
                    )
                }
            }
            if (needsTyre) {
                // Tyre replacement with no tyre chosen yet: the one gap left in the quote.
                Row(
                    Modifier.fillMaxWidth().background(Color(0xFFFFF6E8)).clickable { vm.openItemPicker(tyres = true) }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(Icons.Outlined.TireRepair, null, tint = Warning, modifier = Modifier.size(20.dp))
                    Text("Which tyres? Choose them for the quote.", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = TextPrimary, modifier = Modifier.weight(1f))
                    Text("Choose", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp, color = Warning)
                }
            }
            var pricedIndex = 0
            rows.forEachIndexed { i, r ->
                val amount = if (r.product != null) priced.first.getOrNull(pricedIndex++) else null
                if (i > 0 || needsTyre) Box(Modifier.fillMaxWidth().padding(horizontal = 14.dp).height(1.dp).background(Hairline))
                QuoteRow(r, amount, vm)
            }
        }
        }

        Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))

        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            Text("TOTAL", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, letterSpacing = 1.sp, color = TextSecondary, modifier = Modifier.weight(1f).padding(bottom = 6.dp))
            Text(formatMUR(priced.second), fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, color = TextPrimary)
        }

        val ready = s.canStartTyreIntake
        Box(
            Modifier.fillMaxWidth().height(56.dp).clip(RoundedCornerShape(14.dp)).background(if (ready) Accent else CardBg)
                .border(if (ready) 0.dp else 1.dp, if (ready) Color.Transparent else Hairline, RoundedCornerShape(14.dp))
                .clickable(enabled = ready) { if (vm.startQuotation()) onStartQuote() },
            contentAlignment = Alignment.Center,
        ) {
            if (ready) {
                Text("Start quotation  →", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, color = AccentInk)
            } else {
                // Not ready: the button says what is still missing instead of just greying out.
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Icon(Icons.Outlined.Schedule, null, tint = TextMuted, modifier = Modifier.size(16.dp))
                    Text(summaryMissing(s), fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

@Composable
private fun QuoteRow(r: IntakeRow, amount: Long?, vm: IntakeViewModel) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 54.dp).padding(horizontal = 14.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(r.name, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextPrimary, maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 18.sp)
            when {
                r.product == null -> Text("No catalogue price: set it on the quote", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = Warning, maxLines = 1, overflow = TextOverflow.Ellipsis)
                r.product.attrLabel.isNotBlank() -> Text(r.product.attrLabel, fontFamily = Mono, fontSize = 11.5.sp, color = TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                r.service != null -> Text("From the ticked service", fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextMuted, maxLines = 1)
            }
        }
        // Every line's quantity is set here — a ticked service too (balancing two wheels, not
        // four). Minus at one takes the line off (and unticks its service).
        fun setQty(q: Int) {
            if (r.service != null) vm.setServiceQty(r.service, q) else r.product?.let { vm.setExtraQty(it.id, q) }
        }
        Row(
            Modifier.height(36.dp).background(Inset, RoundedCornerShape(10.dp)).padding(horizontal = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MiniStep(Icons.Outlined.Remove, "One fewer ${r.name}") { setQty(r.qty - 1) }
            Text(r.qty.toString(), fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = TextPrimary, textAlign = TextAlign.Center, modifier = Modifier.widthIn(min = 22.dp))
            MiniStep(Icons.Outlined.Add, "One more ${r.name}") { setQty(r.qty + 1) }
        }
        Text(
            amount?.let { formatMUR(it) } ?: "—",
            fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = TextPrimary,
            textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.widthIn(min = 92.dp),
        )
    }
}

@Composable
private fun MiniStep(icon: ImageVector, description: String, onClick: () -> Unit) {
    Box(Modifier.size(34.dp).clip(RoundedCornerShape(8.dp)).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Icon(icon, description, tint = TextSecondary, modifier = Modifier.size(15.dp))
    }
}

/**
 * The catalogue, to add to the visit's quote: tyres (narrowed to the size typed at intake,
 * when there is one) or services. A tap adds it; tapping again adds one more.
 */
@Composable
private fun ItemPicker(s: IntakeState, vm: IntakeViewModel) {
    var tyres by rememberSaveable { mutableStateOf(s.pickerTyres) }
    var query by rememberSaveable { mutableStateOf("") }
    var bySize by rememberSaveable { mutableStateOf(true) }
    val sizeQuery = remember(s.tyreSize) { TyreSizes.parseSizeQuery(s.tyreSize) }
    val shown = remember(s.products, tyres, query, bySize, sizeQuery) {
        s.products.filter { p ->
            val isService = p.kind == "service"
            (if (tyres) !isService else isService) &&
                (!tyres || !bySize || sizeQuery == null || TyreSizes.sizeMatches(p.tyreSize, sizeQuery)) &&
                (query.isBlank() || p.matchesSearch(query))
        }.sortedWith(compareBy({ it.tyreSize == null }, { it.name }))
    }
    Dialog(onDismissRequest = vm::closeItemPicker, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(
            Modifier.fillMaxSize().background(Color(0x9E0C1424)).clickable { vm.closeItemPicker() }.padding(24.dp),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                // Swallows taps inside the card (a disabled clickable lets them through to the
                // backdrop, which closes the picker on any tap between rows).
                Modifier.widthIn(max = 720.dp).fillMaxWidth().fillMaxHeight(.88f).clip(RoundedCornerShape(20.dp)).background(CardBg)
                    .clickable(interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, indication = null) {}
                    .padding(22.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Add to the quote", fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp, color = TextPrimary, modifier = Modifier.weight(1f))
                    IconButton(Icons.Filled.Close, "Close") { vm.closeItemPicker() }
                }
                Row(
                    Modifier.fillMaxWidth().height(52.dp).background(InsetAlt, RoundedCornerShape(14.dp)).padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Segment("Tyres", tyres, icon = Icons.Outlined.TireRepair, modifier = Modifier.weight(1f)) { tyres = true }
                    Segment("Services", !tyres, icon = Icons.Outlined.Build, modifier = Modifier.weight(1f)) { tyres = false }
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    FilledInput(
                        value = query, onValueChange = { query = it },
                        placeholder = if (tyres) "Search brand, name or size…" else "Search services…",
                        modifier = Modifier.weight(1f), height = 52.dp, radius = 12.dp, bg = Inset, leadingSearch = true,
                    )
                    if (tyres && sizeQuery != null) {
                        // The size typed at intake narrows the tyres; one tap shows every size.
                        Box(
                            Modifier.height(52.dp).clip(RoundedCornerShape(12.dp)).background(if (bySize) Accent else Inset)
                                .clickable { bySize = !bySize }.padding(horizontal = 16.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                if (bySize) "Size ${s.tyreSize.trim()} ✓" else "All sizes",
                                fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp,
                                color = if (bySize) Color.White else TextSecondary, maxLines = 1,
                            )
                        }
                    }
                }
                Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())) {
                    if (shown.isEmpty()) Text(
                        if (tyres) "No tyre in the catalogue matches." else "No service in the catalogue matches.",
                        fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = TextMuted,
                        modifier = Modifier.padding(vertical = 12.dp),
                    )
                    shown.forEach { p ->
                        val added = s.extras.firstOrNull { it.productId == p.id }?.qty ?: 0
                        val unit = remember(p, s.pricing) {
                            val l = intakeQuoteLines(listOf(IntakeItem(p.id, 1)), listOf(p), s.pricing)
                            intakeTotals(l, listOf(p), s.pricing.companies).totalCents
                        }
                        Row(
                            Modifier.fillMaxWidth().heightIn(min = 60.dp).clickable { vm.addExtra(p) }.padding(vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(p.name, fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                if (p.attrLabel.isNotBlank()) Text(p.attrLabel, fontFamily = Mono, fontSize = 12.sp, color = TextMuted, maxLines = 1)
                            }
                            Text(formatMUR(unit), fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 16.sp, color = TextPrimary)
                            Spacer(Modifier.width(14.dp))
                            Box(
                                Modifier.height(40.dp).widthIn(min = 96.dp).clip(RoundedCornerShape(10.dp))
                                    .background(if (added > 0) Accent else AccentSoft).padding(horizontal = 12.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    if (added > 0) "Added ×$added" else "Add",
                                    fontFamily = Barlow, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp,
                                    color = if (added > 0) Color.White else Accent,
                                )
                            }
                        }
                        Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    PrimaryAction("Done", Modifier.width(160.dp), h = 52.dp) { vm.closeItemPicker() }
                }
            }
        }
    }
}
