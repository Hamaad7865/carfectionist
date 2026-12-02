package mu.carfection.pos.core.data

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Sends that carry on after their window closes. Emailing a document makes the server build its
 * PDF first (~8–13 s, 2026-12-02), and the cashier should not stand and watch it: Send closes the
 * window at once, the send runs HERE — on the app's own scope, so leaving the screen does not
 * cancel it — and a card at the bottom of every screen says "Sending…", then "Sent ✓" or what
 * went wrong with a Retry (ui/SendTrayCards.kt).
 *
 * The caller still gets the result ([start] returns it) to update its own screen while that
 * screen is alive — a quotation that the send numbered, for instance.
 */
@Singleton
class SendTray @Inject constructor() {
    enum class State { SENDING, SENT, FAILED }

    data class Item(val id: Long, val key: String, val text: String, val state: State)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val ids = AtomicLong()
    private val _items = MutableStateFlow<List<Item>>(emptyList())
    val items = _items.asStateFlow()

    /** What a failed card runs again, by card id. */
    private val retries = HashMap<Long, () -> Unit>()

    /**
     * Run [block] in the background under a card reading [sending]. [error] says whether the
     * result failed (null = it went), [sent] what the card says when it did. One send per [key]
     * at a time: a second tap while the first is still going gets the first's result.
     * [retryBlock] is what Retry runs (defaults to [block]).
     */
    fun <T> start(
        key: String,
        sending: String,
        sent: (T) -> String,
        error: (T) -> String?,
        retryBlock: (suspend () -> T)? = null,
        block: suspend () -> T,
    ): Deferred<T> {
        inFlight[key]?.let { @Suppress("UNCHECKED_CAST") return it as Deferred<T> }
        val id = ids.incrementAndGet()
        val out = CompletableDeferred<T>()
        inFlight[key] = out
        _items.update { list -> list.filterNot { it.key == key } + Item(id, key, sending, State.SENDING) }
        scope.launch {
            val r = runCatching { block() }
            inFlight.remove(key)
            val result = r.getOrNull()
            val err = if (r.isFailure) (r.exceptionOrNull()?.message ?: "Network error") else error(result as T)
            if (err == null) {
                set(id, sent(result as T), State.SENT)
                out.complete(result)
                // A success needs no answer: it goes away on its own.
                delay(5_000)
                dismiss(id)
            } else {
                set(id, err, State.FAILED)
                retries[id] = { start(key, sending, sent, error, retryBlock, retryBlock ?: block) }
                if (r.isFailure) out.completeExceptionally(r.exceptionOrNull()!!) else out.complete(result as T)
            }
        }
        return out
    }

    fun retry(id: Long) {
        val again = retries.remove(id) ?: return
        dismiss(id)
        again()
    }

    fun dismiss(id: Long) {
        retries.remove(id)
        _items.update { list -> list.filterNot { it.id == id } }
    }

    private val inFlight = HashMap<String, CompletableDeferred<*>>()

    private fun set(id: Long, text: String, state: State) =
        _items.update { list -> list.map { if (it.id == id) it.copy(text = text, state = state) else it } }
}
