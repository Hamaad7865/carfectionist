package mu.carfection.pos.core.network

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.postgrest.postgrest
import io.github.jan.supabase.postgrest.query.Columns
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import mu.carfection.pos.BuildConfig
import java.io.BufferedReader
import java.net.HttpURLConnection
import java.net.URL
import javax.inject.Inject
import javax.inject.Singleton

@Serializable
private data class QueuePrintBody(
    val requestKey: String,
    val copies: Int = 1,
    val deviceCode: String? = null,
    val group: Boolean = false,
)

@Serializable
private data class QueuedJobDto(val id: String, val documentId: String, val number: String? = null)

@Serializable
private data class QueuePrintResponse(
    val ok: Boolean = false,
    val error: String? = null,
    val jobs: List<QueuedJobDto> = emptyList(),
    val stationOnline: Boolean = false,
)

@Serializable
data class PrintJobStatusDto(
    val id: String,
    val status: String,
    val error: String? = null,
)

/** [error] null means it was queued; [jobIds] are what to watch; [stationOnline] false = queued but the laptop is off. */
data class QueueOutcome(val error: String?, val jobIds: List<String> = emptyList(), val stationOnline: Boolean = false)

/**
 * "Print on laptop" — the tablet has no A4 printer, the laptop does (USB, no network). The
 * tablet asks the web app to queue the document (/api/documents/{id}/print, as the operator);
 * the print station program on the laptop picks it up and prints it. The tablet then reads
 * the job rows (RLS: own shop only) to show "Printed" or why it failed.
 */
@Singleton
class PrintJobApi @Inject constructor(private val client: SupabaseClient) {
    private val base = BuildConfig.POS_WEB_URL.trimEnd('/')
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    suspend fun queue(documentId: String, requestKey: String, group: Boolean): QueueOutcome = withContext(Dispatchers.IO) {
        val token = client.auth.currentAccessTokenOrNull()
            ?: return@withContext QueueOutcome("Not signed in — sign in again and retry.")
        val body = json.encodeToString(QueuePrintBody(requestKey = requestKey, group = group))
        val conn = (URL("$base/api/documents/$documentId/print").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 30_000
            doOutput = true
            setRequestProperty("authorization", "Bearer $token")
            setRequestProperty("content-type", "application/json")
            setRequestProperty("accept", "application/json")
        }
        try {
            conn.outputStream.use { it.write(body.toByteArray()) }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader()?.use(BufferedReader::readText) ?: ""
            val parsed = runCatching { json.decodeFromString<QueuePrintResponse>(text) }.getOrNull()
            when {
                parsed?.ok == true -> QueueOutcome(null, parsed.jobs.map { it.id }, parsed.stationOnline)
                parsed?.error != null -> QueueOutcome(parsed.error)
                code == 403 -> QueueOutcome("Your role can't print documents.")
                else -> QueueOutcome("Couldn't reach the printer (HTTP $code)")
            }
        } catch (e: Exception) {
            QueueOutcome("No connection — check the internet and try again.")
        } finally {
            conn.disconnect()
        }
    }

    suspend fun status(jobIds: List<String>): List<PrintJobStatusDto> = withContext(Dispatchers.IO) {
        if (jobIds.isEmpty()) return@withContext emptyList()
        client.postgrest.from("print_jobs")
            .select(Columns.raw("id, status, error")) { filter { isIn("id", jobIds) } }
            .decodeList<PrintJobStatusDto>()
    }
}
