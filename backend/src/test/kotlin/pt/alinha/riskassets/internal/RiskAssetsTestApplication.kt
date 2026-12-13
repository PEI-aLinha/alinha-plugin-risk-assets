package pt.alinha.riskassets.internal

import org.springframework.boot.SpringBootConfiguration
import org.springframework.boot.autoconfigure.EnableAutoConfiguration
import org.springframework.boot.persistence.autoconfigure.EntityScan
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.data.jpa.repository.config.EnableJpaRepositories
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.http.HttpStatus
import org.springframework.http.ProblemDetail
import org.springframework.web.ErrorResponseException
import org.testcontainers.postgresql.PostgreSQLContainer
import pt.alinha.pluginapi.OrganizationProfileDescriber
import pt.alinha.pluginapi.OrganizationProfileDescription
import pt.alinha.pluginapi.TenantId
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import pt.alinha.core.access.Permissions
import pt.alinha.core.access.internal.AccessWebConfig
import pt.alinha.core.access.internal.RequiresPermissionInterceptor
import pt.alinha.core.access.internal.RolePermissionRegistry
import pt.alinha.core.access.internal.SecurityConfig
import pt.alinha.core.aigateway.AiDraft
import pt.alinha.core.aigateway.AiGateway
import pt.alinha.core.aigateway.AiQuestionRequest
import pt.alinha.core.aigateway.AiRequest
import pt.alinha.core.aigateway.AiRiskScenario
import pt.alinha.core.aigateway.AiRiskScenarioRequest
import pt.alinha.core.aigateway.AiTask
import pt.alinha.core.audit.AuditTrail
import pt.alinha.core.audit.internal.AuditActor
import pt.alinha.core.audit.internal.JpaAuditTrail
import pt.alinha.core.compliance.RoadmapActionRef
import pt.alinha.core.compliance.RoadmapActions
import pt.alinha.core.identity.DisplayName
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.registry.PluginRegistry
import pt.alinha.core.tenant.IssuedInvitation
import pt.alinha.core.tenant.PendingInvitation
import pt.alinha.core.tenant.TenantContext
import pt.alinha.core.tenant.TenantMember
import pt.alinha.core.tenant.TenantMembership
import pt.alinha.core.tenant.internal.CorrelationIdFilter
import pt.alinha.core.tenant.internal.HibernateTenantResolver
import pt.alinha.core.tenant.internal.JwtTenantContext
import pt.alinha.core.tenant.internal.ScopedCorrelationContext
import pt.alinha.core.tenant.internal.TenantResolutionInterceptor
import pt.alinha.core.tenant.internal.TenantWebConfig
import pt.alinha.riskassets.RiskAssetsPlugin
import pt.alinha.riskassets.internal.web.AssetController
import pt.alinha.riskassets.internal.web.CriticalServiceController
import pt.alinha.riskassets.internal.web.InventoryExportController
import pt.alinha.riskassets.internal.web.RiskAssetsProblems
import pt.alinha.riskassets.internal.web.RiskController
import pt.alinha.riskassets.internal.web.RiskProblems

/**
 * The plugin with the core's real RBAC, tenant resolution and audit trail on PostgreSQL. Only the JWT decoder is a
 * fake. Services and controllers are added to the `@Import` as they are created.
 * Token value: `<role>.<sub>.<tenant>` (a colon is not allowed in a Bearer token); a consultant's tenant goes to
 * `tenants`, a client user's to `tenant_id`.
 */
@SpringBootConfiguration
@EnableAutoConfiguration
@EntityScan(basePackages = ["pt.alinha.riskassets", "pt.alinha.core.audit"])
@EnableJpaRepositories(basePackages = ["pt.alinha.riskassets"])
@Import(
    SecurityConfig::class, AccessWebConfig::class, RequiresPermissionInterceptor::class,
    RolePermissionRegistry::class, PluginRegistry::class,
    TenantWebConfig::class, TenantResolutionInterceptor::class, JwtTenantContext::class,
    HibernateTenantResolver::class, CorrelationIdFilter::class, ScopedCorrelationContext::class,
    AuditActor::class, JpaAuditTrail::class,
    RiskAssetsPlugin::class,
    CriticalServiceCatalog::class, CriticalServiceController::class, RiskAssetsProblems::class,
    AssetInventory::class, AssetController::class,
    InventoryExport::class, InventoryExportController::class,
    RiskService::class, RiskController::class, RiskProblems::class, RiskOwners::class,
    SuggestionService::class, pt.alinha.riskassets.internal.web.SuggestionController::class,
    RiskAssetsApiService::class, AssetAssistantContext::class, RiskAssistantContext::class, RiskAssetsBriefing::class,
    ListAssetsTool::class, GetAssetTool::class, ListCriticalServicesTool::class, ListRisksTool::class,
    InventoryAssistantActions::class, ListIntegrationSuggestionsTool::class, SuggestionAssistantActions::class,
    ProfileSuggestionIntake::class, RiskScenarioDraftService::class,
    pt.alinha.core.aigateway.internal.AiProblems::class,
    RiskChatActions::class,
)
class RiskAssetsTestApplication {
    @Bean
    fun fakeMembership(tenants: TenantContext) = FakeMembership(tenants)

    @Bean
    fun aiServiceProperties() = pt.alinha.core.aigateway.internal.AiServiceProperties()

    @Bean
    fun fakeAiGateway(audit: AuditTrail) = FakeAiGateway(audit)

    @Bean
    fun fakeProfile(tenants: TenantContext) = FakeProfileDescriber(tenants)

    @Bean
    fun fakeRoadmap(tenants: TenantContext) = FakeRoadmap(tenants)

    @Bean
    @Primary
    fun fakePermissions(registry: RolePermissionRegistry, tenants: TenantContext) = FakePermissions(registry, tenants)

    @Bean
    fun fakeUserDirectory() = FakeUserDirectory()

    @Bean
    @Primary
    fun testJwtDecoder(): JwtDecoder = JwtDecoder { token ->
        val (role, sub, tenant) = (token.split(".") + listOf("", "")).take(3)
        val builder = Jwt.withTokenValue(token).header("alg", "none").subject(sub).claim("email_verified", true)
            .claim("realm_access", mapOf("roles" to listOf(role)))
        when {
            tenant.isEmpty() -> Unit
            role == "consultant" -> builder.claim("tenants", listOf(tenant))
            else -> builder.claim("tenant_id", tenant)
        }
        builder.build()
    }
}

object RiskAssetsDatabase {
    val postgres: PostgreSQLContainer = PostgreSQLContainer("postgres:17").apply { start() }

    fun register(registry: DynamicPropertyRegistry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl)
        registry.add("spring.datasource.username", postgres::getUsername)
        registry.add("spring.datasource.password", postgres::getPassword)
        registry.add("spring.jpa.hibernate.ddl-auto") { "validate" }
        // As in the application: a session opened before the tenant is known would keep "no tenant".
        registry.add("spring.jpa.open-in-view") { "false" }
        registry.add("spring.flyway.locations") { "classpath:db/migration" }
        registry.add("spring.security.oauth2.resourceserver.jwt.issuer-uri") { "https://keycloak.test/realms/alinha" }
        registry.add("spring.security.oauth2.resourceserver.jwt.audiences") { "alinha-api" }
        // Every test class has its own context (its own @DynamicPropertySource), and Spring keeps them all open. At
        // Hikari's default of 10 connections each, eleven classes use up PostgreSQL's max_connections of 100 and the
        // last context to start fails with "too many clients". As in the core's AuditTestSupport.
        registry.add("spring.datasource.hikari.maximum-pool-size") { MAX_POOL_SIZE }
        registry.add("spring.datasource.hikari.minimum-idle") { 1 }
    }

    /** Enough for a request plus the second connection the race tests open while it holds its lock. */
    private const val MAX_POOL_SIZE = 4
}

/**
 * The core's members, without the identity provider: tests add people to an organization with [add], or make the
 * provider fail with [failing].
 */
class FakeMembership(private val tenants: TenantContext) : TenantMembership {
    private val members = ConcurrentHashMap<TenantId, List<TenantMember>>()
    @Volatile var failing = false

    fun add(tenant: UUID, subject: String, name: String?, email: String? = null, role: String = "analyst") {
        members.merge(TenantId(tenant), listOf(TenantMember(subject, email, name, role))) { a, b -> a + b }
    }

    fun reset(tenant: UUID) {
        members.remove(TenantId(tenant))
    }

    override fun members(): List<TenantMember> {
        if (failing) {
            throw ErrorResponseException(
                HttpStatus.SERVICE_UNAVAILABLE,
                ProblemDetail.forStatus(HttpStatus.SERVICE_UNAVAILABLE).apply { setProperty("code", "IDENTITY_UNAVAILABLE") },
                null,
            )
        }
        return members[tenants.current()].orEmpty()
    }

    override fun invite(email: String): IssuedInvitation = throw UnsupportedOperationException()
    override fun pendingInvitations(): List<PendingInvitation> = emptyList()
    override fun revokeInvitation(invitationId: UUID) = throw UnsupportedOperationException()
    override fun acceptForCurrentUser(token: String): TenantId = throw UnsupportedOperationException()
    override fun removeAnalyst(subject: String) = throw UnsupportedOperationException()
}

/**
 * The AI Gateway, without the AI Service: [scenario] is what the risk-scenario draft answers (or [failure] is thrown), and
 * [requests] keeps what the plugin asked. [recordProvenance] writes the same audit entry as the core's gateway.
 */
class FakeAiGateway(private val audit: AuditTrail) : AiGateway {
    val requests = java.util.concurrent.CopyOnWriteArrayList<AiRiskScenarioRequest>()
    @Volatile var scenario = AiRiskScenario(
        "O servidor fica cifrado e a empresa perde o acesso aos ficheiros durante dias.", 8000, 40000,
        "Guardar uma cópia fora do servidor.", 1800,
    )
    @Volatile var failure: RuntimeException? = null

    override fun draftRiskScenario(request: AiRiskScenarioRequest): AiDraft {
        requests += request
        failure?.let { throw it }
        return AiDraft(
            text = "Cenário", model = "fake-model", promptVersion = "risk-scenario.v1", sources = emptyList(),
            generatedAt = java.time.Instant.parse("2026-12-13T10:00:00Z"), riskScenario = scenario,
        )
    }

    override fun recordProvenance(draft: AiDraft, task: AiTask, entityType: String, entityId: String) {
        audit.record("ai.draft.created", entityType, entityId, mapOf("task" to task.wireName), draft.provenance())
    }

    override fun draft(request: AiRequest): AiDraft = throw UnsupportedOperationException()
    override fun requestDraft(request: AiRequest, requestedBy: String, entityType: String, entityId: String) =
        throw UnsupportedOperationException()
    override fun ask(request: AiQuestionRequest): AiDraft = throw UnsupportedOperationException()
}

/** The organization plugin's profile, without the organization plugin: tests give a tenant a profile with [set]. */
class FakeProfileDescriber(private val tenants: TenantContext) : OrganizationProfileDescriber {
    private val profiles = ConcurrentHashMap<TenantId, OrganizationProfileDescription>()

    fun set(tenant: UUID, profile: OrganizationProfileDescription) {
        profiles[TenantId(tenant)] = profile
    }

    override fun describe(): OrganizationProfileDescription? = profiles[tenants.current()]
}

/**
 * The assessment plugin's roadmap, without the assessment plugin: tests add actions to an organization's roadmap with
 * [add]. Like the real one, [find] answers for the current tenant only.
 */
class FakeRoadmap(private val tenants: TenantContext) : RoadmapActions {
    private val actions = ConcurrentHashMap<TenantId, List<RoadmapActionRef>>()

    /** A new action of [tenant]'s roadmap, closing [controlId]. */
    fun add(tenant: UUID, controlId: String? = "GV.OC-01"): UUID {
        val action = RoadmapActionRef(UUID.randomUUID(), UUID.nameUUIDFromBytes(tenant.toString().toByteArray()), controlId)
        actions.merge(TenantId(tenant), listOf(action)) { a, b -> a + b }
        return action.id
    }

    private val proposals = ConcurrentHashMap<TenantId, List<String>>()
    private val frameworks = ConcurrentHashMap<TenantId, List<String?>>()
    private val withoutRoadmap = ConcurrentHashMap.newKeySet<TenantId>()
    private val notValidated = ConcurrentHashMap.newKeySet<TenantId>()

    fun reset(tenant: UUID) {
        actions.remove(TenantId(tenant))
        proposals.remove(TenantId(tenant))
        frameworks.remove(TenantId(tenant))
        withoutRoadmap.remove(TenantId(tenant))
        notValidated.remove(TenantId(tenant))
    }

    /** [tenant]'s roadmap is still a draft: the client does not see the register yet. Validated by default. */
    fun unvalidate(tenant: UUID) {
        notValidated += TenantId(tenant)
    }

    /** The consultant validates [tenant]'s roadmap. */
    fun validate(tenant: UUID) {
        notValidated -= TenantId(tenant)
    }

    override fun isValidated(): Boolean = tenants.current() !in notValidated

    /** [tenant] has no roadmap yet: proposals are refused. */
    fun removeRoadmap(tenant: UUID) {
        withoutRoadmap += TenantId(tenant)
    }

    /** Titles proposed through [addProposed] for [tenant], in order. */
    fun proposed(tenant: UUID): List<String> = proposals[TenantId(tenant)].orEmpty()

    /** The framework each proposal of [tenant] was made for (null: the default roadmap), in order. */
    fun proposedFor(tenant: UUID): List<String?> = frameworks[TenantId(tenant)].orEmpty()

    override fun find(ids: Collection<UUID>): List<RoadmapActionRef> =
        actions[tenants.current()].orEmpty().filter { it.id in ids }

    override fun addProposed(title: String): RoadmapActionRef? = addProposed(title, null)

    override fun addProposed(title: String, framework: String?): RoadmapActionRef? {
        val tenant = tenants.current()
        if (tenant in withoutRoadmap) return null
        val action = RoadmapActionRef(UUID.randomUUID(), UUID.nameUUIDFromBytes(tenant.toString().toByteArray()), null)
        actions.merge(tenant, listOf(action)) { a, b -> a + b }
        proposals.merge(tenant, listOf(title)) { a, b -> a + b }
        frameworks.merge(tenant, listOf(framework)) { a, b -> a + b }
        return action
    }
}

/**
 * The core's permission check, plus `roadmap:edit`, which the assessment plugin declares and is not here: as in the
 * application, whoever may edit risks (the consultant) may edit the roadmap, unless a test takes it away with
 * [withoutRoadmapEdit] to cover a role that would have `risk:edit` only.
 */
class FakePermissions(private val registry: RolePermissionRegistry, private val tenants: TenantContext) : Permissions {
    private val denied = ConcurrentHashMap.newKeySet<TenantId>()

    fun withoutRoadmapEdit(tenant: UUID) {
        denied += TenantId(tenant)
    }

    override fun has(resource: String, action: String): Boolean =
        if (resource == "roadmap" && action == "edit") {
            tenants.current() !in denied && registry.has("risk", "edit")
        } else {
            registry.has(resource, action)
        }
}

/**
 * The core's names, without the identity provider: [name] gives a subject its display name. Like the core, a subject
 * without one is "Utilizador removido", and [failing] answers the core's 503 `IDENTITY_UNAVAILABLE`.
 */
class FakeUserDirectory : UserDirectory {
    private val names = ConcurrentHashMap<String, DisplayName>()
    @Volatile var failing = false
    @Volatile var calls = 0
        private set

    fun name(subject: String, name: String) {
        names[subject] = DisplayName(name, DisplayNameKind.PERSON)
    }

    fun reset() {
        names.clear()
        failing = false
        calls = 0
    }

    override fun names(subjects: Collection<String>): Map<String, DisplayName> {
        calls++
        if (failing) {
            throw ErrorResponseException(
                HttpStatus.SERVICE_UNAVAILABLE,
                ProblemDetail.forStatus(HttpStatus.SERVICE_UNAVAILABLE).apply { setProperty("code", "IDENTITY_UNAVAILABLE") },
                null,
            )
        }
        return subjects.distinct().associateWith { names[it] ?: DisplayName("Utilizador removido", DisplayNameKind.REMOVED) }
    }
}
