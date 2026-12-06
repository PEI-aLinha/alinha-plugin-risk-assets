package pt.alinha.riskassets.internal.persistence

import jakarta.persistence.Column
import jakarta.persistence.Embeddable
import java.util.UUID

/**
 * A roadmap action linked to a risk's mitigation (US36), by id only: the action belongs to the assessment plugin, so
 * there is no foreign key. [controlId] is the catalogue control the action closes, copied when the link is made, so a
 * newer roadmap (new action ids) can still rank that control's action by the risk. Null for a proposed action.
 */
@Embeddable
data class RiskActionLink(
    @Column(name = "action_id", nullable = false) val actionId: UUID,
    @Column(name = "control_id") val controlId: String?,
)
