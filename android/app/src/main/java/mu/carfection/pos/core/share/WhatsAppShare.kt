package mu.carfection.pos.core.share

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build

/**
 * "Send on WhatsApp" the way any Android app shares a file: hand the invoice PDF to the WhatsApp
 * app installed on THIS tablet and let the cashier tap Send. Nothing here talks to a server or to
 * Meta — the chat opens on the shop's own WhatsApp number. (The server-side send on
 * Carfectionist's number is DocumentSendApi, and stays shut for the tyre centre.)
 *
 * There is no way to ask beforehand whether a number is on WhatsApp, and we do not try to guess
 * (number-checker libraries break WhatsApp's terms and can get the shop's number banned):
 * WhatsApp itself says "this number isn't on WhatsApp" when the chat opens.
 */
object WhatsAppShare {
    const val BUSINESS = "com.whatsapp.w4b"
    const val CONSUMER = "com.whatsapp"

    /** WhatsApp Business first (the tyre centre registers its own number there), then WhatsApp. */
    private val PREFERENCE = listOf(BUSINESS, CONSUMER)

    /** The app to target out of what is [installed]; null when neither is. */
    fun choosePackage(installed: Set<String>): String? = PREFERENCE.firstOrNull { it in installed }

    /** The undocumented-but-long-honoured extra that opens the chat on a given customer. */
    fun jid(digits: String) = "$digits@s.whatsapp.net"

    /** wa.me link with the caption — the fallback when the targeted share isn't honoured. */
    fun waMeUri(digits: String, caption: String): Uri =
        Uri.parse("https://wa.me/$digits?text=${Uri.encode(caption)}")

    /**
     * The share itself: [uris] are content:// PDFs (FileProvider), one per bill. [pkg] pins the
     * WhatsApp app and [digits] the chat; with [pkg] null this is the plain Android share sheet.
     */
    fun sendIntent(uris: List<Uri>, caption: String, digits: String?, pkg: String?): Intent {
        require(uris.isNotEmpty()) { "Nothing to share" }
        val intent = if (uris.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
        else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
        intent.type = "application/pdf"
        intent.putExtra(Intent.EXTRA_TEXT, caption)
        if (pkg != null) intent.setPackage(pkg)
        if (pkg != null && digits != null) intent.putExtra("jid", jid(digits))
        // The grant has to ride on the clip: with several streams the receiver only gets read
        // access to what is listed in clipData.
        intent.clipData = ClipData.newRawUri("invoice", uris[0]).also { c -> uris.drop(1).forEach { c.addItem(ClipData.Item(it)) } }
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return intent
    }

    /** Which of the WhatsApp apps are installed. Needs the <queries> entries in the manifest. */
    fun installed(context: Context): Set<String> = PREFERENCE.filter { isInstalled(context.packageManager, it) }.toSet()

    @Suppress("DEPRECATION")
    private fun isInstalled(pm: PackageManager, pkg: String): Boolean = try {
        if (Build.VERSION.SDK_INT >= 33) pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0)) else pm.getPackageInfo(pkg, 0)
        true
    } catch (_: PackageManager.NameNotFoundException) { false }

    sealed interface Outcome {
        /** WhatsApp opened (we cannot see past that: the cashier still has to tap Send). */
        data class Opened(val pkg: String) : Outcome
        /** Neither WhatsApp app is on this tablet. */
        data object NotInstalled : Outcome
        /** WhatsApp was there but would not take the share. */
        data class Failed(val message: String) : Outcome
    }

    /** Open WhatsApp on the customer's chat with the PDFs attached. Never throws. */
    fun open(context: Context, uris: List<Uri>, caption: String, digits: String): Outcome {
        val pkg = choosePackage(installed(context)) ?: return Outcome.NotInstalled
        return try {
            context.startActivity(sendIntent(uris, caption, digits, pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            Outcome.Opened(pkg)
        } catch (_: ActivityNotFoundException) {
            Outcome.NotInstalled
        } catch (e: SecurityException) {
            Outcome.Failed(e.message ?: "WhatsApp wouldn't take the file")
        }
    }

    /** The plain Android share sheet with the PDFs — for when the targeted share isn't honoured. */
    fun openChooser(context: Context, uris: List<Uri>, caption: String): Outcome = try {
        val chooser = Intent.createChooser(sendIntent(uris, caption, digits = null, pkg = null), "Share invoice").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(chooser)
        Outcome.Opened("chooser")
    } catch (e: Exception) {
        Outcome.Failed(e.message ?: "Nothing could take the file")
    }

    /** wa.me with the words only (no PDF) — last resort, opens in WhatsApp or the browser. */
    fun openWaMe(context: Context, digits: String, caption: String): Outcome = try {
        context.startActivity(Intent(Intent.ACTION_VIEW, waMeUri(digits, caption)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Outcome.Opened("wa.me")
    } catch (e: Exception) {
        Outcome.Failed(e.message ?: "Couldn't open WhatsApp")
    }
}
