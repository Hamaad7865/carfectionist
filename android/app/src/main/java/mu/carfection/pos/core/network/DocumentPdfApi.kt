package mu.carfection.pos.core.network

import android.content.Context
import android.net.Uri
import androidx.core.content.FileProvider
import dagger.hilt.android.qualifiers.ApplicationContext
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mu.carfection.pos.BuildConfig
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import javax.inject.Inject
import javax.inject.Singleton

/** The invoice PDFs to hand to the WhatsApp app: either the saved files, or why not. */
sealed interface PdfFetch {
    data class Ready(val uris: List<Uri>) : PdfFetch
    data class Failed(val message: String) : PdfFetch
}

/**
 * Downloads an issued invoice's PDF from the web app's own renderer (GET /api/documents/{id}/pdf,
 * the same PDF the back office prints and downloads — there is no second PDF engine) with the
 * operator's token, saves it in the cache and returns a FileProvider content:// Uri for
 * WhatsApp. Only the file moves; no message is sent by anyone but the cashier.
 */
@Singleton
class DocumentPdfApi @Inject constructor(
    private val client: SupabaseClient,
    @ApplicationContext private val context: Context,
) {
    private val base = BuildConfig.POS_WEB_URL.trimEnd('/')
    private val dir get() = File(context.cacheDir, "shared_docs")

    suspend fun fetch(documentIds: List<String>, names: List<String?>): PdfFetch = withContext(Dispatchers.IO) {
        val token = client.auth.currentAccessTokenOrNull()
            ?: return@withContext PdfFetch.Failed("Not signed in — sign in again and retry.")
        dir.mkdirs()
        dir.listFiles()?.forEach { it.delete() } // only the PDFs of the share in hand are kept
        val uris = ArrayList<Uri>()
        for ((i, id) in documentIds.withIndex()) {
            val file = File(dir, safeName(names.getOrNull(i), id))
            val err = download(id, token, file)
            if (err != null) return@withContext PdfFetch.Failed(err)
            uris += FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        }
        PdfFetch.Ready(uris)
    }

    private fun download(id: String, token: String, into: File): String? {
        val conn = (URL("$base/api/documents/$id/pdf").openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 60_000 // the Worker renders the PDF on request
            setRequestProperty("authorization", "Bearer $token")
            setRequestProperty("accept", "application/pdf")
        }
        return try {
            val code = conn.responseCode
            if (code !in 200..299) return when (code) {
                401 -> "Couldn't sign in to get the PDF — sign in again and retry."
                403 -> "This account can't share invoices."
                404 -> "That invoice wasn't found."
                503 -> "The invoice PDF isn't available right now."
                else -> "Couldn't get the invoice PDF (HTTP $code)."
            }
            conn.inputStream.use { input -> into.outputStream().use { input.copyTo(it) } }
            // A PDF starts with "%PDF" — anything else (an HTML error page) must not go to a customer.
            val head = ByteArray(4)
            val n = into.inputStream().use { it.read(head) }
            if (n != 4 || String(head, Charsets.ISO_8859_1) != "%PDF") { into.delete(); "Couldn't get the invoice PDF." } else null
        } catch (e: Exception) {
            into.delete()
            e.message ?: "Network error"
        } finally {
            conn.disconnect()
        }
    }

    private fun safeName(number: String?, id: String): String =
        (number?.takeIf { it.isNotBlank() } ?: id).replace(Regex("[^A-Za-z0-9._-]"), "_") + ".pdf"
}
