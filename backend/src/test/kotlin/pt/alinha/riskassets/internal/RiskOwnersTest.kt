package pt.alinha.riskassets.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import pt.alinha.core.identity.DisplayName
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.tenant.IssuedInvitation
import pt.alinha.core.tenant.PendingInvitation
import pt.alinha.core.tenant.TenantMember
import pt.alinha.core.tenant.TenantMembership
import pt.alinha.pluginapi.TenantId
import java.util.UUID

/** [RiskOwners] without Spring or a database: the members come from the core, their names from the user directory. */
class RiskOwnersTest {
    private val ana = UUID.randomUUID()
    private val rui = UUID.randomUUID()

    private class Members(var members: List<TenantMember>) : TenantMembership {
        override fun members() = members
        override fun invite(email: String): IssuedInvitation = throw UnsupportedOperationException()
        override fun pendingInvitations(): List<PendingInvitation> = emptyList()
        override fun revokeInvitation(invitationId: UUID) = throw UnsupportedOperationException()
        override fun acceptForCurrentUser(token: String): TenantId = throw UnsupportedOperationException()
        override fun removeAnalyst(subject: String) = throw UnsupportedOperationException()
    }

    private class Names(private val names: Map<String, String>) : UserDirectory {
        val asked = mutableListOf<Collection<String>>()

        override fun names(subjects: Collection<String>): Map<String, DisplayName> {
            asked += subjects
            return subjects.associateWith { DisplayName(names[it] ?: "Utilizador removido", DisplayNameKind.PERSON) }
        }
    }

    private fun member(id: UUID, name: String?, role: String = "analyst") = TenantMember(id.toString(), "x@empresa.pt", name, role)

    @Test
    fun `owners are named by the user directory, in the core's order`() {
        val members = Members(listOf(member(ana, "Ana (Keycloak)", "responsible"), member(rui, null)))
        val names = Names(mapOf(ana.toString() to "Ana Sousa", rui.toString() to "Utilizador sem nome"))

        val owners = RiskOwners(members, names).owners()

        assertThat(owners).containsExactly(RiskOwnerView(ana, "Ana Sousa"), RiskOwnerView(rui, "Utilizador sem nome"))
        assertThat(names.asked).containsExactly(listOf(ana.toString(), rui.toString()))
    }

    @Test
    fun `accounts whose sub is not a UUID are left out and never sent for a name`() {
        val members = Members(listOf(member(ana, "Ana"), TenantMember("service-account", null, "Bot", "analyst")))
        val names = Names(mapOf(ana.toString() to "Ana Sousa"))

        assertThat(RiskOwners(members, names).owners()).containsExactly(RiskOwnerView(ana, "Ana Sousa"))
        assertThat(names.asked.flatten()).doesNotContain("service-account")
    }

    @Test
    fun `an organization without members asks for no names`() {
        val names = Names(emptyMap())

        assertThat(RiskOwners(Members(emptyList()), names).owners()).isEmpty()
        assertThat(names.asked).isEmpty()
    }

    @Test
    fun `only members may own a risk, whatever their name`() {
        val members = Members(listOf(member(ana, null)))
        val owners = RiskOwners(members, Names(emptyMap()))

        assertThat(owners.errorsFor(ana)).isEmpty()
        assertThat(owners.errorsFor(rui).map { it.field }).containsExactly("ownerId")
        assertThat(owners.errorsFor(rui, stored = rui)).isEmpty()
    }
}
