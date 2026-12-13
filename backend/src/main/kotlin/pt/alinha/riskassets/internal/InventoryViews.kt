package pt.alinha.riskassets.internal

import pt.alinha.riskassets.internal.domain.AssetType
import pt.alinha.riskassets.internal.domain.Criticality
import pt.alinha.riskassets.internal.persistence.AssetEntity
import pt.alinha.riskassets.internal.persistence.CriticalServiceEntity
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

data class CriticalServiceView(
    val id: UUID,
    val version: Long,
    val name: String,
    val description: String?,
    val owner: String,
    val criticality: Criticality,
    val createdAt: Instant,
    val updatedAt: Instant,
)

data class CriticalServicePage(val items: List<CriticalServiceView>, val page: Int, val pageSize: Int, val total: Long)

internal fun CriticalServiceEntity.toView() =
    CriticalServiceView(id, version, name, description, owner, criticality, createdAt, updatedAt)

data class AssetView(
    val id: UUID,
    val version: Long,
    val name: String,
    val type: AssetType,
    val description: String?,
    val owner: String,
    val criticality: Criticality,
    /** Sorted ascending, as the contract promises. */
    val serviceIds: List<UUID>,
    /** When a vendor is next reviewed; null for any other type. */
    val nextReviewOn: LocalDate?,
    val createdAt: Instant,
    val updatedAt: Instant,
)

data class AssetPage(val items: List<AssetView>, val page: Int, val pageSize: Int, val total: Long)

internal fun AssetEntity.toView() = AssetView(
    id, version, name, type, description, owner, criticality,
    services.map { it.id }.sortedBy { it.toString() }, nextReviewOn, createdAt, updatedAt,
)
