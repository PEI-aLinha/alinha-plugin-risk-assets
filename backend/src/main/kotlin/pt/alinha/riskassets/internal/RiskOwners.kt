package pt.alinha.riskassets.internal

import org.springframework.stereotype.Service
import pt.alinha.core.tenant.TenantMembership
import pt.alinha.riskassets.internal.domain.FieldError
import java.util.UUID

/** Someone who may be responsible for a risk (`RiskOwner` in the contract): only an id and a name to show. */
data class RiskOwnerView(val id: UUID, val name: String)

private const val NO_NAME = "Sem nome"
private const val NOT_A_MEMBER = "Escolha uma pessoa da organização."

/**
 * The people of the current organization who may own a risk: its members (Designated Officer and analysts), read from
 * the core's [TenantMembership]. Consultants are assigned, not members, so they cannot own one.
 *
 * Not @Transactional, and called before [RiskService] opens its transaction: the core asks the identity provider,
 * which must not happen inside one. A failure there is the core's 503 `IDENTITY_UNAVAILABLE`.
 */
@Service
class RiskOwners(private val membership: TenantMembership) {

    /** Designated Officer first, then by name (the core's order). Accounts whose `sub` is not a UUID are left out. */
    fun owners(): List<RiskOwnerView> = membership.members().mapNotNull { member ->
        member.subject.toUuidOrNull()?.let { RiskOwnerView(it, member.name ?: member.email ?: NO_NAME) }
    }

    /**
     * The `ownerId` error, if [ownerId] is not a member. [stored] is the owner saved on the risk being updated: sent
     * back unchanged it is accepted, even if that person has left the organization since.
     */
    fun errorsFor(ownerId: UUID?, stored: UUID? = null): List<FieldError> {
        if (ownerId == null || ownerId == stored) return emptyList()
        val isMember = membership.members().any { it.subject == ownerId.toString() }
        return if (isMember) emptyList() else listOf(FieldError("ownerId", NOT_A_MEMBER))
    }
}

private fun String.toUuidOrNull(): UUID? = runCatching { UUID.fromString(this) }.getOrNull()
