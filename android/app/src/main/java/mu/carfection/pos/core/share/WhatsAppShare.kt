package mu.carfection.pos.core.share

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build

/**
 * "Send on WhatsApp" from the WhatsApp app installed on THIS tablet: a wa.me link opens the chat
 * on the customer's number with the message (and the invoice's public link) typed in, and the
 * cashier taps Send. Nothing here talks to a server or to Meta — the chat opens on the shop's
 * own WhatsApp number. (The server-side send on Carfectionist's number is DocumentSendApi, and
 * stays shut for the tyre centre.)
 *
 * Why a link and not the PDF file: sharing a file to WhatsApp cannot choose a chat for a number
 * that isn't saved in the tablet's contacts — WhatsApp opens its contact picker and asks for the
 * number again. wa.me goes straight to the number.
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

    /** The chat on [digits] with [text] typed in. */
    fun waMeUri(digits: String, text: String): Uri =
        Uri.parse("https://wa.me/$digits?text=${Uri.encode(text)}")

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
        /** WhatsApp was there but would not open the chat. */
        data class Failed(val message: String) : Outcome
    }

    /** Open WhatsApp on the customer's chat with [text] ready to send. Never throws. */
    fun open(context: Context, text: String, digits: String): Outcome {
        val pkg = choosePackage(installed(context)) ?: return Outcome.NotInstalled
        return try {
            context.startActivity(Intent(Intent.ACTION_VIEW, waMeUri(digits, text)).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            Outcome.Opened(pkg)
        } catch (_: ActivityNotFoundException) {
            Outcome.NotInstalled
        } catch (e: SecurityException) {
            Outcome.Failed(e.message ?: "WhatsApp wouldn't open the chat")
        }
    }

    /** The plain Android share sheet with the message — for when WhatsApp isn't here or won't open. */
    fun openChooser(context: Context, text: String): Outcome = try {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        context.startActivity(Intent.createChooser(send, "Share invoice").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Outcome.Opened("chooser")
    } catch (e: Exception) {
        Outcome.Failed(e.message ?: "Nothing could take the message")
    }
}
