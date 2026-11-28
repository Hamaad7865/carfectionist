package mu.carfection.pos.feature.appointments

import mu.carfection.pos.core.network.CustomerDto
import mu.carfection.pos.core.network.JobBoardDto
import mu.carfection.pos.core.network.JobCustomerDto
import mu.carfection.pos.core.network.JobVehicleDto
import mu.carfection.pos.core.network.VehicleDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

/**
 * "Select customer" on a new booking (tyre centre, 2026-11-28): the cars whose job is ready
 * or finished today come first, one tap fills the booking; any other customer is searched,
 * then their car is tapped, and the booking is filled the same way.
 */
class BookingCustomerPickTest {

    private val today = LocalDate.of(2026, 11, 28)

    private fun job(id: String, status: String, readyAt: String? = null, deliveredAt: String? = null, customer: String? = "c-$id", vehicle: String? = "v-$id") =
        JobBoardDto(
            id = id, status = status, customerId = customer, vehicleId = vehicle, readyAt = readyAt, deliveredAt = deliveredAt,
            customers = JobCustomerDto(name = "Shei", phone = "5 712 3344"),
            vehicles = JobVehicleDto(plate = "1727 JZ 19", make = "Toyota", model = "Vitz", colour = "Silver"),
        )

    @Test
    fun `a ready job is offered, whenever it became ready`() {
        val rows = readyNow(listOf(job("a", "ready", readyAt = "2026-11-20T09:00:00+00:00")), today)
        assertEquals(listOf("a"), rows.map { it.id })
    }

    @Test
    fun `a job finished today is offered, one finished yesterday is not`() {
        val rows = readyNow(
            listOf(
                // 23:30 on the 27th in Mauritius is 19:30 UTC: yesterday there
                job("yesterday", "delivered", deliveredAt = "2026-11-27T19:30:00+00:00"),
                // 01:00 on the 28th in Mauritius is 21:00 UTC on the 27th: today there
                job("today", "delivered", deliveredAt = "2026-11-27T21:00:00+00:00"),
            ),
            today,
        )
        assertEquals(listOf("today"), rows.map { it.id })
    }

    @Test
    fun `work still going on, and a job with no customer or no car, are not offered`() {
        val rows = readyNow(
            listOf(
                job("busy", "in_progress"),
                job("nobody", "ready", readyAt = "2026-11-28T06:00:00Z", customer = null),
                job("nocar", "ready", readyAt = "2026-11-28T06:00:00Z", vehicle = null),
            ),
            today,
        )
        assertEquals(emptyList<String>(), rows.map { it.id })
    }

    @Test
    fun `the latest first, and one row per customer and car`() {
        val older = job("older", "ready", readyAt = "2026-11-28T05:00:00Z", customer = "c1", vehicle = "v1")
        val newer = job("newer", "ready", readyAt = "2026-11-28T08:00:00Z", customer = "c1", vehicle = "v1")
        val other = job("other", "delivered", deliveredAt = "2026-11-28T07:00:00Z", customer = "c2", vehicle = "v2")
        assertEquals(listOf("newer", "other"), readyNow(listOf(older, other, newer), today).map { it.id })
    }

    @Test
    fun `a ready job fills the customer, the car and the day it was done, and keeps what was typed`() {
        val typed = AppointmentDraft(scheduledDate = LocalDate.of(2026, 12, 5), scheduledTime = LocalTime.of(10, 0), service = "Balancing", notes = "Call first")
        val d = typed.withJob(job("a", "delivered", deliveredAt = "2026-11-28T06:00:00Z"))
        assertEquals("c-a", d.customerId)
        assertEquals("Shei", d.customerName)
        assertEquals("5 712 3344", d.customerPhone)
        assertEquals("v-a", d.vehicleId)
        assertEquals("1727 JZ 19", d.regNo)
        assertEquals("Toyota", d.make)
        assertEquals("Vitz", d.model)
        assertEquals("Silver", d.colour)
        assertEquals(LocalDate.of(2026, 11, 28), d.alignedOn)
        assertEquals(LocalDate.of(2026, 12, 5), d.scheduledDate)
        assertEquals(LocalTime.of(10, 0), d.scheduledTime)
        assertEquals("Balancing", d.service)
        assertEquals("Call first", d.notes)
    }

    @Test
    fun `an empty note says which job the booking follows`() {
        val d = AppointmentDraft().withJob(job("4a95abcd-0000", "ready", readyAt = "2026-11-28T06:00:00Z"))
        assertEquals("Follow-up from JOB-4A95ABCD", d.notes)
    }

    @Test
    fun `a searched customer fills the booking with the car tapped`() {
        val cars = listOf(VehicleDto("v1", "88 JN 12", "Nissan", "Note", "White"), VehicleDto("v2", "41 MR 03", "Kia", "Picanto", null))
        val d = AppointmentDraft().withCustomer(CustomerDto("c9", "Anil Ramdin", "5 700 0000"), cars, cars[1])
        assertEquals("c9", d.customerId)
        assertEquals("Anil Ramdin", d.customerName)
        assertEquals("5 700 0000", d.customerPhone)
        assertEquals("v2", d.vehicleId)
        assertEquals("41 MR 03", d.regNo)
        assertEquals("Kia", d.make)
        assertEquals("Picanto", d.model)
        assertEquals("", d.colour)
        assertEquals(cars, d.vehicleOptions)
    }

    @Test
    fun `another customer after a ready job keeps nothing of that job`() {
        val fromJob = AppointmentDraft().withJob(job("aaaa1111", "delivered", deliveredAt = "2026-11-25T06:00:00Z"), today = today)
        val d = fromJob.withCustomer(CustomerDto("c9", "Anil Ramdin", null), emptyList(), null, today = today)
        assertEquals("", d.notes)
        assertEquals(today, d.alignedOn)
        assertNull(d.fromJobId)
    }

    @Test
    fun `another ready job after a ready job names the new job and its day`() {
        val first = AppointmentDraft().withJob(job("aaaa1111", "delivered", deliveredAt = "2026-11-25T06:00:00Z"), today = today)
        val d = first.withJob(job("bbbb2222", "ready", readyAt = "2026-11-28T06:00:00Z"), today = today)
        assertEquals("Follow-up from JOB-BBBB2222", d.notes)
        assertEquals(LocalDate.of(2026, 11, 28), d.alignedOn)
        assertEquals("bbbb2222", d.fromJobId)
    }

    @Test
    fun `a note typed by hand stays whichever customer is picked`() {
        val typed = AppointmentDraft(notes = "Call first").withJob(job("aaaa1111", "ready", readyAt = "2026-11-25T06:00:00Z"), today = today)
        assertEquals("Call first", typed.withCustomer(CustomerDto("c9", "Anil Ramdin", null), emptyList(), null, today = today).notes)
        assertEquals("Call first", typed.withJob(job("bbbb2222", "ready", readyAt = "2026-11-28T06:00:00Z"), today = today).notes)
    }

    @Test
    fun `a searched customer with no car leaves the car to be typed`() {
        val before = AppointmentDraft(regNo = "OLD 1", make = "Old")
        val d = before.withCustomer(CustomerDto("c9", "Anil Ramdin", null), emptyList(), null)
        assertNull(d.vehicleId)
        assertEquals("", d.regNo)
        assertEquals("", d.make)
        assertEquals("", d.customerPhone)
    }
}
