package pt.alinha.riskassets.internal

import org.springframework.stereotype.Service
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.tenant.TenantMembership
import pt.alinha.riskassets.internal.domain.FieldError
import java.util.UUID

/** Someone who may be responsible for a risk (`RiskOwner` in the contract): only an id and a name, never the email. */
data class RiskOwnerView(val id: UUID, val name: String)

/** The core's label for a member without a name; only used if the directory left a member out. */
private const val UNNAMED = "Utilizador sem nome"
private const val NOT_A_MEMBER = "Escolha uma pessoa da organização."

/**
 * The people of the current organization who may own a risk: its members (Designated Officer and analysts), read from
 * the core's [TenantMembership]. Consultants are assigned, not members, so they cannot own one. Their names come from
 * the core's [UserDirectory], so an owner is named here exactly as in the rest of the app (alinha#204).
 *
 * Not @Transactional, and called before [RiskService] opens its transaction: the core asks the identity provider,
 * which must not happen inside one. A failure there is the core's 503 `IDENTITY_UNAVAILABLE`.
 */
@Service
class RiskOwners(private val membership: TenantMembership, private val users: UserDirectory) {

    /** Designated Officer first, then by name (the core's order). Accounts whose `sub` is not a UUID are left out. */
    fun owners(): List<RiskOwnerView> {
        val members = membership.members().mapNotNull { member -> member.subject.toUuidOrNull()?.let { member.subject to it } }
        if (members.isEmpty()) return emptyList()
        // One call per page of subjects; an organization has far fewer members than the directory's limit per call.
        val names = members.map { it.first }.chunked(UserDirectory.MAX_SUBJECTS).fold(emptyMap<String, String>()) { acc, page ->
            acc + users.names(page).mapValues { it.value.name }
        }
        return members.map { (subject, id) -> RiskOwnerView(id, names[subject] ?: UNNAMED) }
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
