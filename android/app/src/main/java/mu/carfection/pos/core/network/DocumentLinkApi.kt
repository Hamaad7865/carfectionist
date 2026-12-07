package mu.carfection.pos.core.network

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mu.carfection.pos.BuildConfig
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import javax.inject.Inject
import javax.inject.Singleton

/** The public invoice links to put in the WhatsApp message, or why not. */
sealed interface LinkFetch {
    data class Ready(val urls: List<String>) : LinkFetch
    data class Failed(val message: String) : LinkFetch
}

/**
 * Asks the web app for each invoice's public PDF link (GET /api/documents/{id}/link, the same
 * /d/<token> link the emailed receipts carry) with the operator's token. The link goes in the
 * message text, so WhatsApp opens on the customer's number via wa.me — a shared PDF file cannot
 * pick a chat for a number that isn't saved in the tablet's contacts. Only the cashier sends.
 */
@Singleton
class DocumentLinkApi @Inject constructor(private val client: SupabaseClient) {
    private val base = BuildConfig.POS_WEB_URL.trimEnd('/')

    suspend fun fetch(documentIds: List<String>): LinkFetch = withContext(Dispatchers.IO) {
        val token = client.auth.currentAccessTokenOrNull()
            ?: return@withContext LinkFetch.Failed("Not signed in — sign in again and retry.")
        val urls = ArrayList<String>()
        for (id in documentIds) {
            when (val r = link(id, token)) {
                is LinkFetch.Failed -> return@withContext r
                is LinkFetch.Ready -> urls += r.urls
            }
        }
        LinkFetch.Ready(urls)
    }

    private fun link(id: String, token: String): LinkFetch {
        val conn = (URL("$base/api/documents/$id/link").openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 20_000
            setRequestProperty("authorization", "Bearer $token")
            setRequestProperty("accept", "application/json")
        }
        return try {
            val code = conn.responseCode
            if (code !in 200..299) return LinkFetch.Failed(
                when (code) {
                    401 -> "Couldn't sign in to get the invoice link — sign in again and retry."
                    403 -> "This account can't share invoices."
                    404 -> "That invoice wasn't found."
                    else -> "Couldn't get the invoice link (HTTP $code)."
                },
            )
            val url = JSONObject(conn.inputStream.bufferedReader().use { it.readText() }).optString("url")
            if (url.startsWith("https://") || url.startsWith("http://")) LinkFetch.Ready(listOf(url)) else LinkFetch.Failed("Couldn't get the invoice link.")
        } catch (e: Exception) {
            LinkFetch.Failed(e.message ?: "Network error")
        } finally {
            conn.disconnect()
        }
    }
}
