package mu.carfection.pos.feature.contacts

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import mu.carfection.pos.core.data.OpenJobBus
import mu.carfection.pos.core.network.ContactDto
import mu.carfection.pos.core.network.ContactVehicleDto
import mu.carfection.pos.core.network.JobBoardDto
import mu.carfection.pos.core.network.PosApi
import mu.carfection.pos.core.network.uiMessage
import javax.inject.Inject

/** One photo on a history job, with its signed URL ready for Coil. */
data class HistoryPhotoUi(
    val id: String,
    val url: String?,
    /** "before" | "after" — the intake/finish phases staff speak in. */
    val phase: String,
    val caption: String?,
)

/** One job in the customer's history, its photos riding along. */
data class JobHistoryUi(val job: JobBoardDto, val photos: List<HistoryPhotoUi> = emptyList())

data class CustomerHistoryState(
    val loading: Boolean = true,
    val customerId: String = "",
    val customerName: String = "",
    val jobs: List<JobHistoryUi> = emptyList(),
    val error: String? = null,
)

/** What the Contacts search box is matched against — the owner picks with three buttons. */
enum class ContactSearchMode(val label: String) {
    CUSTOMER("Customer"),
    CAR("Car"),
    PLATE("Plate"),
}

data class ContactsState(
    val loading: Boolean = true,
    val query: String = "",
    val mode: ContactSearchMode = ContactSearchMode.CUSTOMER,
    val contacts: List<ContactDto> = emptyList(),
    /**
     * Why each card matched, keyed by customer id — the plate in PLATE mode, "Make Model"
     * in CAR mode. Shown under the name so the match reads as a match, not a coincidence.
     */
    val matchHint: Map<String, String> = emptyMap(),
    /** The card that is open. Null = the list. */
    val open: ContactDto? = null,
    /** The vehicle being edited. A NEW car is `editing = null` with `adding = true`. */
    val editing: ContactVehicleDto? = null,
    val adding: Boolean = false,
    val draftPlate: String = "",
    val draftMake: String = "",
    val draftModel: String = "",
    val draftColour: String = "",
    val draftCategory: String = "",
    val draftCoated: Boolean = false,
    val draftNote: String = "",
    val draftActive: Boolean = true,
    /** Editing WHO the customer is — name, contact details, and for a company BRN + VAT. */
    val editingCustomer: Boolean = false,
    val draftCustName: String = "",
    val draftCustPhone: String = "",
    val draftCustEmail: String = "",
    val draftCustAddress: String = "",
    val draftCustBrn: String = "",
    val draftCustVat: String = "",
    val draftCustNotes: String = "",
    /** Retired cars are hidden by default - they are history, not the working list. */
    val showRetired: Boolean = false,
    /** The customer whose full work history is on screen. Null = the list. */
    val history: CustomerHistoryState? = null,
    /** The invoice/quote document opened from a history card. Null = closed. */
    val docDetail: mu.carfection.pos.core.network.SaleHistoryDto? = null,
    /** The live credit note against [docDetail], when it is an invoice that has one. */
    val docCreditNote: mu.carfection.pos.core.network.DocIdNumberDto? = null,
    val docLoading: Boolean = false,
    val addingCustomer: Boolean = false,
    val newName: String = "",
    val newPhone: String = "",
    /** Prefills Send by email on this customer's quotes and invoices. */
    val newEmail: String = "",
    /** Individual vs business — a business carries BRN + VAT onto its invoices. */
    val newIsCompany: Boolean = false,
    val newBrn: String = "",
    val newVat: String = "",
    val newAddress: String = "",
    val startingJob: Boolean = false,
    val startedJobId: String? = null,
    val busy: Boolean = false,
    val error: String? = null,
    val toast: String? = null,
)

/**
 * The customer book, on the tablet.
 *
 * The back office has had contacts all along; the shop floor has not — so "has this car been
 * coated, and what do we know about it" meant asking someone or digging through old jobs. That
 * fact belongs on the CAR and is what this screen is for.
 */
@HiltViewModel
class ContactsViewModel @Inject constructor(
    private val api: PosApi,
    private val catalog: mu.carfection.pos.core.data.CatalogRepository,
    private val openJobBus: OpenJobBus,
    private val session: mu.carfection.pos.core.data.SessionRepository,
) : ViewModel() {
    private val _s = MutableStateFlow(ContactsState())
    val state = _s.asStateFlow()

    private var searchJob: Job? = null

    /** Only the newest load may land — an earlier, slower one must not overwrite it. */
    private var loadGen = 0

    /**
     * Every entry re-reads the book, like Jobs/Checkout/Stock do. This ViewModel outlives the
     * tab (it is activity-scoped), so loading once in `init` meant one empty answer stayed on
     * screen all day. A repeat entry refreshes in place rather than flashing "Loading…".
     */
    fun onShown() = load(_s.value.query, quiet = _s.value.contacts.isNotEmpty())

    fun setQuery(q: String) {
        _s.update { it.copy(query = q) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            delay(250) // let typing settle before asking the server
            load(q)
        }
    }

    /** Switch what the box searches against and re-run the current term at once. */
    fun setMode(m: ContactSearchMode) {
        if (_s.value.mode == m) return
        _s.update { it.copy(mode = m, matchHint = emptyMap()) }
        searchJob?.cancel()
        load(_s.value.query)
    }

    fun load(term: String, quiet: Boolean = false) {
        val mode = _s.value.mode
        val gen = ++loadGen
        if (!quiet) _s.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            // Without a live sign-in the server answers an empty book, not an error — so ask
            // first, and say why rather than show "No customers yet."
            val blocked = session.readsUnavailableReason()
            if (gen != loadGen) return@launch
            if (blocked != null) {
                _s.update { it.copy(loading = false, error = blocked) }
                return@launch
            }
            runCatching { fetchFor(mode, term) }
                .onSuccess { rows ->
                    if (gen != loadGen) return@onSuccess
                    _s.update { st ->
                        st.copy(
                            loading = false, error = null,
                            contacts = displayOrder(rows, term, mode), matchHint = matchHints(rows, term, mode),
                            // Keep the open card pointed at the same customer, with fresh cars.
                            open = st.open?.let { o -> rows.firstOrNull { it.id == o.id } ?: o },
                        )
                    }
                }
                .onFailure { e -> if (gen == loadGen) _s.update { it.copy(loading = false, error = e.uiMessage()) } }
        }
    }

    /** Blank means the whole book, whatever the mode — consistent with the customer list. */
    private suspend fun fetchFor(mode: ContactSearchMode, term: String): List<ContactDto> =
        when {
            term.isBlank() -> api.fetchContacts("")
            mode == ContactSearchMode.PLATE -> api.searchContactsByPlate(term)
            mode == ContactSearchMode.CAR -> api.searchContactsByCar(term)
            else -> api.fetchContacts(term)
        }

    fun openContact(c: ContactDto) = _s.update { it.copy(open = c) }
    fun closeContact() = _s.update { it.copy(open = null, editing = null) }

    /** The customer's full work history — every job, with its photos. */
    fun openHistory(c: ContactDto) {
        _s.update { it.copy(open = null, editing = null, editingCustomer = false, history = CustomerHistoryState(customerId = c.id, customerName = c.name)) }
        loadHistory(c.id)
    }

    fun closeHistory() = _s.update { it.copy(history = null) }

    /**
     * Open a document referenced by a history card — the invoice or the quote it came
     * from — with its lines and payments. fetchInvoice reads by ID regardless of doc_type,
     * so one call serves every document kind.
     */
    fun openDoc(id: String) {
        _s.update { it.copy(docLoading = true, docDetail = null, docCreditNote = null) }
        viewModelScope.launch {
            runCatching {
                // An invoice's own rows never say it was credited — the refund sits on the
                // credit note — so that is asked for alongside. If it cannot be answered the
                // document does not open: "paid" with the refund missing is the wrong record.
                api.fetchInvoice(id)?.let { d -> d to if (d.docType == "invoice") api.fetchCreditNoteFor(d.id) else null }
            }
                .onSuccess { loaded ->
                    if (loaded != null) _s.update { it.copy(docLoading = false, docDetail = loaded.first, docCreditNote = loaded.second) }
                    else _s.update { it.copy(docLoading = false, toast = "Couldn't load that document") }
                }
                .onFailure { e -> _s.update { it.copy(docLoading = false, toast = e.uiMessage()) } }
        }
    }

    fun closeDoc() = _s.update { it.copy(docDetail = null, docCreditNote = null, docLoading = false) }

    private fun loadHistory(customerId: String) {
        viewModelScope.launch {
            runCatching {
                val jobs = api.fetchCustomerJobs(customerId)
                val photos = api.fetchPhotosForJobs(jobs.map { it.id })
                // The bucket is private: each photo needs a short-lived signed URL. Signed
                // in parallel — a regular's file can carry a few dozen pictures.
                val signed: List<Pair<String, String?>> = coroutineScope {
                    photos.map { p ->
                        async { p.storagePath to runCatching { api.signedPhotoUrl(p.storagePath) }.getOrNull() }
                    }.map { it.await() }
                }
                val urlByPath: Map<String, String?> = signed.toMap()
                jobs.map { j ->
                    JobHistoryUi(
                        j,
                        photos.filter { it.jobId == j.id }
                            .map { p -> HistoryPhotoUi(p.id, urlByPath[p.storagePath], p.phase, p.caption) },
                    )
                }
            }.onSuccess { list ->
                _s.update { st ->
                    st.history?.takeIf { it.customerId == customerId }
                        ?.let { h -> st.copy(history = h.copy(loading = false, jobs = list)) } ?: st
                }
            }.onFailure { e ->
                _s.update { st ->
                    st.history?.takeIf { it.customerId == customerId }
                        ?.let { h -> st.copy(history = h.copy(loading = false, error = e.uiMessage())) } ?: st
                }
            }
        }
    }

    /** Edit an existing car - identity, coating and note in one place. */
    fun editVehicle(v: ContactVehicleDto) = _s.update {
        it.copy(
            editing = v, adding = false,
            draftPlate = v.plate, draftMake = v.make.orEmpty(), draftModel = v.model.orEmpty(),
            draftColour = v.colour.orEmpty(), draftCategory = v.category.orEmpty(),
            draftCoated = v.isCoated, draftNote = v.notes.orEmpty(), draftActive = v.isActive,
            error = null,
        )
    }

    fun addCustomer() = _s.update {
        it.copy(addingCustomer = true, newName = it.query.trim(), newPhone = "", newEmail = "", newIsCompany = false, newBrn = "", newVat = "", newAddress = "", error = null)
    }
    fun cancelAddCustomer() = _s.update {
        it.copy(addingCustomer = false, newName = "", newPhone = "", newEmail = "", newIsCompany = false, newBrn = "", newVat = "", newAddress = "", error = null)
    }
    fun setNewName(v: String) = _s.update { it.copy(newName = v) }
    fun setNewPhone(v: String) = _s.update { it.copy(newPhone = v) }
    fun setNewEmail(v: String) = _s.update { it.copy(newEmail = v) }
    fun setNewIsCompany(v: Boolean) = _s.update { it.copy(newIsCompany = v) }
    fun setNewBrn(v: String) = _s.update { it.copy(newBrn = v) }
    fun setNewVat(v: String) = _s.update { it.copy(newVat = v) }
    fun setNewAddress(v: String) = _s.update { it.copy(newAddress = v) }

    /** Create the customer, then open their card so the car can be added straight away. */
    fun saveNewCustomer() {
        val st = _s.value
        val name = st.newName.trim()
        if (name.isBlank()) { _s.update { it.copy(error = "Enter a name") }; return }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching {
                val tenant = requireNotNull(catalog.tenantId()) { "not synced" }
                api.insertCustomer(
                    mu.carfection.pos.core.network.NewCustomerDto(
                        tenantId = tenant, name = name, phone = st.newPhone.trim().ifBlank { null },
                        email = st.newEmail.trim().ifBlank { null },
                        isCompany = st.newIsCompany,
                        address = st.newAddress.trim().ifBlank { null },
                        brn = st.newBrn.trim().ifBlank { null },
                        vatNumber = st.newVat.trim().ifBlank { null },
                    ),
                )
            }.onSuccess { c ->
                // Into the local cache too, so intake and the quote picker find them at once
                // rather than inviting a duplicate.
                val email = c.email ?: st.newEmail.trim().ifBlank { null }
                runCatching { catalog.cacheCustomer(mu.carfection.pos.core.database.CustomerEntity(c.id, c.name, c.phone, email)) }
                _s.update {
                    it.copy(
                        busy = false, addingCustomer = false,
                        newName = "", newPhone = "", newEmail = "", newIsCompany = false, newBrn = "", newVat = "", newAddress = "",
                        toast = "Customer added",
                    )
                }
                load("")
                // Open the fresh card with the "add car" form already up — carrying the
                // company flag and fiscal fields, so the card reads right at once.
                _s.update {
                    it.copy(
                        open = mu.carfection.pos.core.network.ContactDto(
                            id = c.id, name = c.name, phone = c.phone, email = email,
                            isCompany = st.newIsCompany,
                            address = st.newAddress.trim().ifBlank { null },
                            brn = st.newBrn.trim().ifBlank { null },
                            vatNumber = st.newVat.trim().ifBlank { null },
                            vehicles = emptyList(),
                        ),
                    )
                }
                addVehicle()
            }.onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /** Add a car to the open customer. */
    fun addVehicle() = _s.update {
        it.copy(
            editing = null, adding = true,
            draftPlate = "", draftMake = "", draftModel = "", draftColour = "", draftCategory = "",
            draftCoated = false, draftNote = "", draftActive = true, error = null,
        )
    }

    fun setDraftPlate(v: String) = _s.update { it.copy(draftPlate = v) }
    fun setDraftMake(v: String) = _s.update { it.copy(draftMake = v) }
    fun setDraftModel(v: String) = _s.update { it.copy(draftModel = v) }
    fun setDraftColour(v: String) = _s.update { it.copy(draftColour = v) }
    fun setDraftCategory(v: String) = _s.update { it.copy(draftCategory = v) }
    fun setDraftCoated(v: Boolean) = _s.update { it.copy(draftCoated = v) }
    fun setDraftNote(v: String) = _s.update { it.copy(draftNote = v) }
    fun toggleShowRetired() = _s.update { it.copy(showRetired = !it.showRetired) }
    fun cancelEdit() = _s.update { it.copy(editing = null, adding = false, error = null) }

    /** Edit who the customer is — seeded from the open card. */
    fun editCustomer(c: ContactDto) = _s.update {
        it.copy(
            editingCustomer = true,
            draftCustName = c.name, draftCustPhone = c.phone.orEmpty(), draftCustEmail = c.email.orEmpty(),
            draftCustAddress = c.address.orEmpty(), draftCustBrn = c.brn.orEmpty(),
            draftCustVat = c.vatNumber.orEmpty(), draftCustNotes = c.notes.orEmpty(),
            error = null,
        )
    }

    fun cancelEditCustomer() = _s.update { it.copy(editingCustomer = false, error = null) }
    fun setDraftCustName(v: String) = _s.update { it.copy(draftCustName = v) }
    fun setDraftCustPhone(v: String) = _s.update { it.copy(draftCustPhone = v) }
    fun setDraftCustEmail(v: String) = _s.update { it.copy(draftCustEmail = v) }
    fun setDraftCustAddress(v: String) = _s.update { it.copy(draftCustAddress = v) }
    fun setDraftCustBrn(v: String) = _s.update { it.copy(draftCustBrn = v) }
    fun setDraftCustVat(v: String) = _s.update { it.copy(draftCustVat = v) }
    fun setDraftCustNotes(v: String) = _s.update { it.copy(draftCustNotes = v) }

    /** Save the customer's identity; reload() then refreshes the open card in place. */
    fun saveCustomer() {
        val st = _s.value
        val cust = st.open ?: return
        val name = st.draftCustName.trim()
        if (name.isBlank()) { _s.update { it.copy(error = "Enter a name") }; return }
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            runCatching {
                api.updateCustomer(
                    cust.id, name,
                    phone = st.draftCustPhone.trim().ifBlank { null },
                    email = st.draftCustEmail.trim().ifBlank { null },
                    address = st.draftCustAddress.trim().ifBlank { null },
                    brn = st.draftCustBrn.trim().ifBlank { null },
                    vatNumber = st.draftCustVat.trim().ifBlank { null },
                    notes = st.draftCustNotes.trim().ifBlank { null },
                )
            }.onSuccess {
                _s.update { it.copy(busy = false, editingCustomer = false, toast = "Customer saved") }
                reload()
            }.onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    /**
     * Mark a car not-used, or bring it back. Retiring also frees its plate, so the same
     * registration can be issued to whoever owns the car next.
     */
    fun setVehicleActive(v: ContactVehicleDto, active: Boolean) {
        _s.update { it.copy(busy = true) }
        viewModelScope.launch {
            runCatching { api.setVehicleActive(v.id, active) }
                .onSuccess {
                    _s.update {
                        it.copy(
                            busy = false, editing = null, adding = false,
                            toast = if (active) "Back in use" else "Marked not used",
                        )
                    }
                    reload()
                }
                .onFailure { e -> _s.update { it.copy(busy = false, error = e.uiMessage()) } }
        }
    }

    fun saveVehicle() {
        val st = _s.value
        val plate = st.draftPlate.trim()
        if (plate.isBlank()) { _s.update { it.copy(error = "Enter a plate") }; return }
        val cust = st.open ?: return
        _s.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            val make = st.draftMake.trim().ifBlank { null }
            val model = st.draftModel.trim().ifBlank { null }
            val colour = st.draftColour.trim().ifBlank { null }
            val category = st.draftCategory.trim().ifBlank { null }
            val note = st.draftNote.trim().ifBlank { null }
            runCatching {
                val id = if (st.adding) {
                    val tenant = requireNotNull(catalog.tenantId()) { "not synced" }
                    api.insertVehicle(
                        mu.carfection.pos.core.network.NewVehicleDto(tenant, cust.id, plate, make, model, colour, category),
                    ).id
                } else {
                    val v = requireNotNull(st.editing)
                    api.updateVehicle(v.id, plate, make, model, colour, category)
                    v.id
                }
                // Coating rides the same save - it is part of what staff came here to record.
                api.setVehicleCoating(id, st.draftCoated, note)
            }.onSuccess {
                _s.update {
                    it.copy(busy = false, editing = null, adding = false, toast = if (st.adding) "Car added" else "Saved")
                }
                reload()
            }.onFailure { e ->
                val msg = e.message ?: ""
                // Match the unique-violation SIGNAL, never the bare word "plate": supabase-kt appends
                // the request URL (…/vehicles?select=…,plate,…) to every error, so contains("plate")
                // fired on EVERY failure — an expired session then read as "already registered" for a
                // plate nobody holds. "duplicate"/"plate_normalized" only appear in a real 23505.
                val dup = msg.contains("duplicate", true) || msg.contains("plate_normalized", true)
                if (dup) {
                    // Name the holder, as intake does - a bare "already exists" is what drove
                    // staff to invent placeholder plates.
                    val owner = api.vehicleOwnerByPlate(plate)
                    val text = if (owner != null) "$plate is already on $owner's card."
                    else "$plate is already registered to another customer."
                    _s.update { it.copy(busy = false, error = text) }
                } else {
                    _s.update { it.copy(busy = false, error = e.uiMessage()) }
                }
            }
        }
    }

    /** Re-fetch in place after an edit; load() keeps the open card pointed at the same customer. */
    private fun reload() = load(_s.value.query, quiet = true)

    /**
     * Start a job straight from the contact card - a returning customer whose car and history
     * are already known should not have to be walked through reception again.
     *
     * [startedJobId] is the hand-off ContactsScreen watches to actually MOVE to the board —
     * Intake/Quote/Jobs all chain into each other this way; Contacts used to set the field and
     * stop, so the toast said "Job started" and the operator was still looking at the customer
     * card. openJobBus is the same request Quote's "View job" makes — the same tap on Jobs opens
     * this exact job instead of just landing on the tab.
     */
    fun startJob(v: ContactVehicleDto) {
        val cust = _s.value.open ?: return
        _s.update { it.copy(startingJob = true, error = null) }
        viewModelScope.launch {
            runCatching { api.createJob(cust.id, v.id, service = null) }
                .onSuccess { id ->
                    openJobBus.request(id)
                    _s.update { it.copy(startingJob = false, startedJobId = id, toast = "Job started for ${v.plate}") }
                }
                .onFailure { e -> _s.update { it.copy(startingJob = false, error = e.uiMessage()) } }
        }
    }

    fun consumeStartedJob() = _s.update { it.copy(startedJobId = null) }

    fun clearToast() = _s.update { it.copy(toast = null) }
}

/**
 * What you typed should lead the list: "z" opens on Zaheer, not on "abdul azize". The
 * server returns matches alphabetically (its pagination needs that order stable), so the
 * page is re-ranked for display — names starting with the term first, then the rest A→Z.
 *
 * Car and plate modes rank on the VEHICLE instead: an exact plate beats a prefix, a
 * prefix beats a mid-string hit, and a make that starts with the term beats one that
 * merely contains it.
 */
internal fun displayOrder(rows: List<ContactDto>, term: String, mode: ContactSearchMode): List<ContactDto> {
    val q = term.trim().lowercase()
    if (q.isEmpty()) return rows
    return when (mode) {
        ContactSearchMode.PLATE -> rows.sortedWith(
            compareBy({ plateRank(it, q) }, { it.name.lowercase() }),
        )
        ContactSearchMode.CAR -> rows.sortedWith(
            compareBy({ carRank(it, q) }, { it.name.lowercase() }),
        )
        ContactSearchMode.CUSTOMER -> rows.sortedWith(
            compareBy(
                { if (it.name.lowercase().startsWith(q)) 0 else 1 },
                { it.name.lowercase() },
            ),
        )
    }
}

/** 0 exact plate, 1 prefix, 2 contains, 3 no vehicle hit (shouldn't happen — server filtered). */
internal fun plateRank(c: ContactDto, q: String): Int {
    var best = 3
    for (v in c.vehicles) {
        val p = v.plate.lowercase()
        best = minOf(best, when {
            p == q -> 0
            p.startsWith(q) -> 1
            p.contains(q) -> 2
            else -> 3
        })
        if (best == 0) break
    }
    return best
}

/** 0 make/model starts with the term, 1 merely contains it, 2 no hit. */
internal fun carRank(c: ContactDto, q: String): Int {
    var best = 2
    for (v in c.vehicles) {
        val mm = listOfNotNull(v.make, v.model).joinToString(" ").lowercase()
        best = minOf(best, when {
            v.make?.lowercase()?.startsWith(q) == true || v.model?.lowercase()?.startsWith(q) == true -> 0
            mm.contains(q) -> 1
            else -> 2
        })
        if (best == 0) break
    }
    return best
}

/**
 * The subtitle each card earns in car/plate mode: the plate that matched, or the car
 * that matched ("Toyota Aqua"). Keyed by customer id; empty in customer mode.
 */
internal fun matchHints(rows: List<ContactDto>, term: String, mode: ContactSearchMode): Map<String, String> {
    val q = term.trim().lowercase()
    if (q.isEmpty() || mode == ContactSearchMode.CUSTOMER) return emptyMap()
    val out = LinkedHashMap<String, String>()
    for (c in rows) {
        val hit = c.vehicles.minWithOrNull(
            compareBy(
                {
                    when (mode) {
                        ContactSearchMode.PLATE -> when {
                            it.plate.lowercase() == q -> 0
                            it.plate.lowercase().startsWith(q) -> 1
                            else -> 2
                        }
                        else -> when {
                            it.make?.lowercase()?.startsWith(q) == true || it.model?.lowercase()?.startsWith(q) == true -> 0
                            else -> 1
                        }
                    }
                },
                { it.plate.lowercase() },
            ),
        ) ?: continue
        val matches = when (mode) {
            ContactSearchMode.PLATE -> hit.plate.lowercase().contains(q)
            else -> listOfNotNull(hit.make, hit.model).joinToString(" ").lowercase().contains(q) ||
                hit.plate.lowercase().contains(q)
        }
        if (!matches) continue
        out[c.id] = when (mode) {
            ContactSearchMode.PLATE -> hit.plate
            else -> {
                val mm = listOfNotNull(hit.make, hit.model).joinToString(" ").trim()
                if (mm.isNotEmpty()) "$mm · ${hit.plate}" else hit.plate
            }
        }
    }
    return out
}

/**
 * What is still owed on a document — null when there is no balance to show.
 *
 * Only a bill can owe. A credit note carries the invoice's total with amount_paid left at 0
 * (its money is the refund's negative mirrors, create_and_issue_credit_note), so
 * "total − paid" there read as the whole bill still owed. Same rule as the web's paymentTrail.
 * A voided invoice owes nothing either: its total stays, its paid is 0.
 */
internal fun balanceOwed(docType: String, totalIncl: Double, amountPaid: Double, voided: Boolean = false): Double? =
    (totalIncl - amountPaid).takeIf { docType == "invoice" && !voided && it > 0.005 }

/**
 * What a credit note sent back to the customer: its refund mirrors, read as money out.
 * A voided credit note refunded nothing that stands — its row only stays because the
 * ledger is append-only.
 */
internal fun refundedOn(payments: List<mu.carfection.pos.core.network.SaleHistoryPaymentDto>, voided: Boolean = false): Double =
    if (voided) 0.0 else -payments.filter { it.reversesPaymentId != null }.sumOf { it.amount }

/**
 * The credit note that handed a payment back, by number — null when none did.
 *
 * A credit note books its refund as negative mirrors on the CREDIT NOTE
 * (create_and_issue_credit_note), so the invoice's own rows show no reversal: the payment
 * still stands and the bill still reads paid, on purpose. The credit note mirrors every
 * payment standing when it is raised, and only those — a mirror, or an original a mirror on
 * this same bill already undid, was never money to hand back. Same rule as the web's
 * paymentControls.
 */
internal fun refundedBy(
    payment: mu.carfection.pos.core.network.SaleHistoryPaymentDto,
    payments: List<mu.carfection.pos.core.network.SaleHistoryPaymentDto>,
    creditedByNumber: String?,
): String? {
    val cancelled = payment.reversesPaymentId != null || wasReversed(payment, payments)
    return creditedByNumber.takeUnless { cancelled }
}

/**
 * Whether a mirror on this same bill already undid this payment — reverse_payment, or
 * change_payment_method, which reverses and re-books. The web's `wasReversed`.
 *
 * Matched on the payment's id, the only thing a mirror's reverses_payment_id points at. A
 * row without one is never matched: null == null would call every standing payment
 * reversed. A credit note's mirrors point at the INVOICE's payments, so nothing a credit
 * note handed back is "reversed" here — that is [refundedBy]'s to say.
 */
internal fun wasReversed(
    payment: mu.carfection.pos.core.network.SaleHistoryPaymentDto,
    payments: List<mu.carfection.pos.core.network.SaleHistoryPaymentDto>,
): Boolean = payment.id != null && payments.any { it.reversesPaymentId == payment.id }

/**
 * The payment rows the document dialog lists, in reading order.
 *
 * A bill shows its whole ledger, as the web's payments panel does: a payment that was
 * reversed and the mirror that undid it, neither one hidden. Oldest first — the embed comes
 * back in no promised order — and change_payment_method books the mirror and its
 * replacement at the same instant, so on a tie the mirror leads.
 *
 * A credit note is the refund: only its mirrors, and none of them once it is voided.
 */
internal fun dialogPaymentRows(
    docType: String,
    voided: Boolean,
    payments: List<mu.carfection.pos.core.network.SaleHistoryPaymentDto>,
): List<mu.carfection.pos.core.network.SaleHistoryPaymentDto> = when {
    docType != "credit_note" -> payments.sortedWith(compareBy({ it.receivedAt ?: "" }, { it.reversesPaymentId == null }))
    voided -> emptyList()
    else -> payments.filter { it.reversesPaymentId != null }
}
