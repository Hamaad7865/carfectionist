package mu.carfection.pos.core.sync

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/**
 * App-wide network reachability. Emits `true` only when the network the app is on is both
 * connected and validated (real internet, not a captive portal), so the sync pill and the
 * outbox reflect whether writes can actually reach Supabase. That is not cosmetic — it decides
 * whether the counter rings a real invoice or hands the customer a provisional slip.
 *
 * Three ways in, because the first one alone left the tablet stuck on "Offline" after it slept:
 *  1. A DEFAULT-network callback. It only ever reports on the network the app is using, so a
 *     guest SSID appearing unvalidated, or cellular flapping beside good Wi-Fi, never flips us.
 *     Each answer comes from the capabilities the callback hands us — the old version re-read
 *     the active network inside the callback, which Android documents as racy (the reading can
 *     be stale), and a stale "not validated" with no later callback stuck the pill on Offline.
 *  2. [recheck] — a direct read, called when the screen comes back on and from the sync button.
 *     A sleeping Samsung freezes the app, and a callback that arrives while it is frozen can be
 *     lost; waking up is exactly when that matters.
 *  3. While offline, a local re-read every [OFFLINE_RECHECK_MS]. It asks the phone's own
 *     network service, not the server, so it costs nothing and sends nothing.
 */
@Singleton
class ConnectivityObserver @Inject constructor(@ApplicationContext ctx: Context) : OnlineSignal {
    private val cm = ctx.getSystemService(ConnectivityManager::class.java)
    private val _online = MutableStateFlow(snapshot())
    override val online: StateFlow<Boolean> = _online.asStateFlow()

    /** Doze / background data limits can block us on a perfectly good network. */
    @Volatile private var blocked = false
    @Volatile private var lastCaps: NetworkCapabilities? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** A direct read. `activeNetwork` is null when there is none or when the app is blocked. */
    private fun snapshot(): Boolean = usable(cm.activeNetwork?.let { cm.getNetworkCapabilities(it) })

    private fun usable(caps: NetworkCapabilities?): Boolean =
        caps != null &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)

    override fun recheck() {
        _online.value = snapshot()
    }

    init {
        cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            // onAvailable is deliberately not handled: on API 26+ it is always followed by
            // onCapabilitiesChanged, and a network that has just appeared is not validated yet.
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                lastCaps = caps
                _online.value = usable(caps) && !blocked
            }
            override fun onBlockedStatusChanged(network: Network, isBlocked: Boolean) {
                blocked = isBlocked
                _online.value = usable(lastCaps) && !isBlocked
            }
            override fun onLost(network: Network) {
                lastCaps = null
                _online.value = false
            }
        })
        scope.launch {
            while (true) {
                delay(OFFLINE_RECHECK_MS)
                if (!_online.value) recheck()
            }
        }
    }

    private companion object {
        const val OFFLINE_RECHECK_MS = 10_000L
    }
}
