package mu.carfection.pos.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mu.carfection.pos.core.network.CompanyDto
import mu.carfection.pos.feature.counter.companyName
import mu.carfection.pos.ui.theme.Accent
import mu.carfection.pos.ui.theme.AccentLine
import mu.carfection.pos.ui.theme.AccentSoft
import mu.carfection.pos.ui.theme.Barlow
import mu.carfection.pos.ui.theme.Hairline
import mu.carfection.pos.ui.theme.Inset
import mu.carfection.pos.ui.theme.TextMuted
import mu.carfection.pos.ui.theme.TextSecondary

/**
 * "Billed by": which company a hand-typed line goes to, on a shop with several (the tyre
 * centre's VAT tyre company and its non-VAT service company). One choice per company, in the
 * shop's company order, each saying whether it charges VAT. Draws nothing on a one-company
 * shop, so those screens are unchanged.
 */
@Composable
fun CompanyPicker(
    companies: List<CompanyDto>,
    selectedId: String?,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (companies.size < 2) return
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("BILLED BY", fontFamily = Barlow, fontWeight = FontWeight.Bold, fontSize = 10.5.sp, letterSpacing = 1.4.sp, color = TextMuted)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            companies.sortedWith(compareBy({ it.sortOrder }, { it.id })).forEach { c ->
                val on = c.id == selectedId
                Column(
                    Modifier.weight(1f).heightIn(min = 54.dp)
                        .background(if (on) AccentSoft else Inset, RoundedCornerShape(12.dp))
                        .border(if (on) 1.5.dp else 1.dp, if (on) AccentLine else Hairline, RoundedCornerShape(12.dp))
                        .clickable(role = Role.RadioButton) { onSelect(c.id) }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(1.dp),
                ) {
                    Text(
                        companyName(c), maxLines = 1, overflow = TextOverflow.Ellipsis,
                        fontFamily = Barlow, fontWeight = FontWeight.SemiBold, fontSize = 13.sp,
                        color = if (on) Accent else TextSecondary,
                    )
                    Text(
                        if (c.vatRegistered) "Charges VAT" else "No VAT",
                        fontFamily = Barlow, fontWeight = FontWeight.Medium, fontSize = 11.5.sp, color = TextMuted,
                    )
                }
            }
        }
    }
}
