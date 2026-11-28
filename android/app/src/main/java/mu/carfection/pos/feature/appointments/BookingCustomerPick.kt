package mu.carfection.pos.feature.appointments

import mu.carfection.pos.core.network.CustomerDto
import mu.carfection.pos.core.network.JobBoardDto
import mu.carfection.pos.core.network.VehicleDto
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.util.Locale

// "Select customer" on a booking (owner's call, 2026-11-28): the cars whose job is ready or
// finished today come first, since the next booking is most often made while the customer
// is at the counter collecting. Any other customer is searched, then one of their cars is
// tapped. Either way the booking is filled, so nothing is typed twice.

/** What "Select customer" opens on: the ready list, the search, and a customer's cars. */
data class CustomerPick(
    val ready: List<JobBoardDto> = emptyList(),
    val loadingReady: Boolean = true,
    val query: String = "",
    val results: List<CustomerDto> = emptyList(),
    val searching: Boolean = false,
    /** A searched customer with several cars: which car is asked next. */
    val chosen: CustomerDto? = null,
    val cars: List<VehicleDto> = emptyList(),
    val loadingCars: Boolean = false,
    val error: String? = null,
)

private fun instantOf(raw: String?): Instant? = raw?.let {
    runCatching { OffsetDateTime.parse(it).toInstant() }.getOrNull() ?: runCatching { Instant.parse(it) }.getOrNull()
}

/** The day a job was done, in the shop's own time: finished if it was collected, else ready. */
fun JobBoardDto.doneOn(zone: ZoneId = APPOINTMENT_ZONE): LocalDate? =
    instantOf(deliveredAt ?: readyAt)?.atZone(zone)?.toLocalDate()

/**
 * The jobs whose customer is likely at the counter: ready (however long ago), or finished
 * today. A job with no customer or no car has nothing to fill a booking with. The latest
 * first, and one row per customer and car.
 */
fun readyNow(jobs: List<JobBoardDto>, today: LocalDate, zone: ZoneId = APPOINTMENT_ZONE): List<JobBoardDto> =
    jobs.filter { j ->
        j.customerId != null && j.vehicleId != null && when (j.status) {
            "ready" -> true
            "delivered" -> j.doneOn(zone) == today
            else -> false
        }
    }
        .sortedByDescending { instantOf(it.deliveredAt ?: it.readyAt) ?: Instant.EPOCH }
        .distinctBy { it.customerId to it.vehicleId }

/** "Follow-up from JOB-4A95ABCD": the note a booking filled from a job is given. */
fun followUpNote(jobId: String): String = "Follow-up from JOB-${jobId.take(8).uppercase(Locale.ROOT)}"

/**
 * What a booking filled from a job keeps when another customer or job is picked: nothing of
 * that job. Its day goes back to today and its own note goes; a note typed by hand stays.
 */
fun AppointmentDraft.forgetJob(today: LocalDate = LocalDate.now(APPOINTMENT_ZONE)): AppointmentDraft {
    val job = fromJobId ?: return this
    return copy(alignedOn = today, notes = if (notes == followUpNote(job)) "" else notes, fromJobId = null)
}

/**
 * A job's customer and car into the booking: name, mobile, car, and the day it was done as
 * the last alignment. The date, time and service already on the booking stay; an empty note
 * says which job it follows.
 */
fun AppointmentDraft.withJob(job: JobBoardDto, zone: ZoneId = APPOINTMENT_ZONE, today: LocalDate = LocalDate.now(zone)): AppointmentDraft {
    val base = forgetJob(today)
    val car = VehicleDto(
        id = job.vehicleId.orEmpty(),
        plate = job.vehicles?.plate.orEmpty(),
        make = job.vehicles?.make,
        model = job.vehicles?.model,
        colour = job.vehicles?.colour,
    )
    return base.copy(
        customerId = job.customerId,
        customerName = job.customers?.name.orEmpty(),
        customerPhone = job.customers?.phone.orEmpty(),
        customerMatches = emptyList(),
        searchingCustomers = false,
        vehicleId = job.vehicleId,
        vehicleOptions = listOf(car),
        loadingVehicles = false,
        regNo = car.plate,
        make = car.make.orEmpty(),
        model = car.model.orEmpty(),
        colour = car.colour.orEmpty(),
        alignedOn = job.doneOn(zone) ?: base.alignedOn,
        notes = base.notes.ifBlank { followUpNote(job.id) },
        fromJobId = job.id,
    )
}

/** A searched customer, with the car tapped (none: the car is typed by hand). */
fun AppointmentDraft.withCustomer(customer: CustomerDto, cars: List<VehicleDto>, car: VehicleDto?, today: LocalDate = LocalDate.now(APPOINTMENT_ZONE)): AppointmentDraft =
    forgetJob(today).copy(
        customerId = customer.id,
        customerName = customer.name,
        customerPhone = customer.phone.orEmpty(),
        customerMatches = emptyList(),
        searchingCustomers = false,
        vehicleId = car?.id,
        vehicleOptions = cars,
        loadingVehicles = false,
        regNo = car?.plate.orEmpty(),
        make = car?.make.orEmpty(),
        model = car?.model.orEmpty(),
        colour = car?.colour.orEmpty(),
    )
