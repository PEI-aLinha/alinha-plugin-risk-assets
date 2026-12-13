package pt.alinha.riskassets.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestMapping
import pt.alinha.core.access.RequiresPermission
import pt.alinha.core.aigateway.AssistantActionKind
import pt.alinha.riskassets.internal.web.AssetController
import pt.alinha.riskassets.internal.web.CriticalServiceController
import pt.alinha.riskassets.internal.web.RiskController
import java.lang.reflect.Method

/** The risk and deletion proposals must describe the endpoints they call, exactly (ADR 0019). */
class RiskChatActionsReflectionTest {
    private val specs = RiskChatActions().actions()
    private val others = (InventoryAssistantActions().actions()).map { it.id }

    private data class Endpoint(val method: Method, val verb: String, val path: String, val permission: String)

    private val endpoints: List<Endpoint> = listOf(RiskController::class.java, AssetController::class.java, CriticalServiceController::class.java)
        .flatMap { controller ->
            controller.methods.mapNotNull { method ->
                val required = method.getAnnotation(RequiresPermission::class.java) ?: return@mapNotNull null
                val base = controller.getAnnotation(RequestMapping::class.java).value.single().removePrefix("/api")
                val (verb, path) = listOfNotNull(
                    method.getAnnotation(GetMapping::class.java)?.let { "GET" to it.value.firstOrNull().orEmpty() },
                    method.getAnnotation(PostMapping::class.java)?.let { "POST" to it.value.firstOrNull().orEmpty() },
                    method.getAnnotation(PutMapping::class.java)?.let { "PUT" to it.value.firstOrNull().orEmpty() },
                    method.getAnnotation(PatchMapping::class.java)?.let { "PATCH" to it.value.firstOrNull().orEmpty() },
                    method.getAnnotation(DeleteMapping::class.java)?.let { "DELETE" to it.value.firstOrNull().orEmpty() },
                ).firstOrNull() ?: return@mapNotNull null
                Endpoint(method, verb, base + path, "${required.resource}:${required.action}")
            }
        }

    @Test
    fun `the core accepts every spec`() {
        val everything = object : pt.alinha.core.access.Permissions {
            override fun has(resource: String, action: String) = true
        }
        val actions = pt.alinha.core.aigateway.internal.AssistantActions(listOf(RiskChatActions()), everything)
        assertThat(actions.all().map { it.id }).containsAll(specs.map { it.id })
    }

    @Test
    fun `the ids are the intended ones, unique, writes, and clash with no other provider or catalogue entry`() {
        assertThat(specs.map { it.id }).containsExactly(
            "update-risk", "mark-risk-treated", "archive-risk", "reopen-risk", "delete-asset", "delete-service",
        )
        assertThat(specs.map { it.kind }).containsOnly(AssistantActionKind.WRITE)
        assertThat(specs.map { it.id }).allMatch { Regex("^[a-z][a-z0-9-]{0,63}$").matches(it) }.doesNotHaveDuplicates()
        val catalogue = setOf(
            "open-page", "create-asset", "create-service", "create-risk", "start-assessment", "invite-analyst",
            "mark-notifications-read", "submit-assessment", "request-ai-roadmap",
        )
        assertThat(specs.map { it.id }).doesNotContainAnyElementsOf(catalogue + others)
    }

    @Test
    fun `every spec calls an existing endpoint with exactly the permission that endpoint requires`() {
        specs.forEach { spec ->
            val request = spec.request!!
            val endpoint = endpoints.singleOrNull { it.verb == request.method && it.path == request.path }
            assertThat(endpoint).describedAs("an endpoint for ${request.method} ${request.path}").isNotNull
            assertThat("${spec.permission!!.resource}:${spec.permission!!.action}").describedAs(spec.id).isEqualTo(endpoint!!.permission)
        }
    }

    @Test
    fun `path placeholders are required entity params named like the endpoint's path variables`() {
        specs.forEach { spec ->
            val request = spec.request!!
            val placeholders = Regex("\\{([A-Za-z]+)}").findAll(request.path).map { it.groupValues[1] }.toSet()
            val endpoint = endpoints.single { it.verb == request.method && it.path == request.path }
            val variables = endpoint.method.parameters.mapNotNull { p -> p.getAnnotation(PathVariable::class.java)?.value?.ifEmpty { p.name } }.toSet()
            assertThat(variables).describedAs(spec.id).isEqualTo(placeholders)
            placeholders.forEach { name ->
                val param = spec.params.single { it.name == name }
                assertThat(param.required).isTrue()
                assertThat(param.entity).isNotNull()
                assertThat(param.personal).isFalse()
            }
        }
    }

    @Test
    fun `the deletions warn that they cannot be undone and the archive that the risk can be reopened`() {
        assertThat(specs.single { it.id == "delete-asset" }.summary).contains("Não é possível desfazer", "riscos ligados")
        assertThat(specs.single { it.id == "delete-service" }.summary).contains("Não é possível desfazer", "ligados")
        assertThat(specs.single { it.id == "archive-risk" }.summary).contains("pode ser reaberto")
        assertThat(specs.single { it.id == "archive-risk" }.params.single { it.name == "reason" }.maxLength).isEqualTo(500)
    }

    @Test
    fun `the update names descriptive attributes only, never a status, level or owner`() {
        val names = specs.single { it.id == "update-risk" }.params.map { it.name }
        assertThat(names).containsExactly(
            "riskId", "threat", "vulnerability", "likelihood", "impact", "treatment", "plainLanguage", "description",
            "acceptanceJustification",
        )
    }

    @Test
    fun `limits of the core's validation hold and summaries only use known placeholders`() {
        specs.forEach { spec ->
            assertThat(spec.label).isNotBlank.hasSizeLessThanOrEqualTo(120)
            assertThat(spec.description.length).isLessThanOrEqualTo(400)
            assertThat(spec.params.size).isLessThanOrEqualTo(12)
            spec.params.forEach { param ->
                assertThat(param.description.length).describedAs("${spec.id}.${param.name}").isLessThanOrEqualTo(200)
                assertThat(param.label!!.length).isLessThanOrEqualTo(80)
                assertThat(param.valueLabels.keys).isSubsetOf(param.values)
            }
            val placeholders = Regex("\\{([A-Za-z]+)}").findAll(spec.summary!!).map { it.groupValues[1] }
            assertThat(placeholders.toList()).isSubsetOf(spec.params.map { it.name })
        }
    }
}
