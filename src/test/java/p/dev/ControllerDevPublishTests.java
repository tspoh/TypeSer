package p.dev;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import p.root.EntityRootEntryPoint;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ControllerDevPublishTests {
    private String previousProjectRoot;
    @org.junit.jupiter.api.BeforeEach
    void sourceRoot(@org.junit.jupiter.api.io.TempDir Path directory) throws Exception {
        previousProjectRoot = System.getProperty("typeser.project-root");
        System.setProperty("typeser.project-root", p.root.ApplicationRegistryTests.prepareSourceRoot(directory).toString());
    }
    @org.junit.jupiter.api.AfterEach
    void restoreRoot() { System.setProperty("typeser.project-root", previousProjectRoot); }

    @Test
    void getAndHeadOnlyShowConfirmationWithoutStartingAnything() throws Exception {
        var controller = spy(new ControllerDevPublish());
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        var result = mvc.perform(local(get("/api/root/publish-js")))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(result).contains("<button type=\"submit\">Publish</button>", "method=\"post\"", "target=\"publish-log\"",
                "<iframe name=\"publish-log\"", "node scripts/typeser.mjs publish dev fixture_b.operations");
        assertThat(result).doesNotContain("<script", "token");
        mvc.perform(local(head("/api/root/publish-js"))).andExpect(status().isOk());
        verify(controller, never()).start(any());
    }

    @Test
    void buttonSubmissionRunsExactlyTheRegistryCommandWithoutAuthentication() throws Exception {
        var controller = spy(new ControllerDevPublish());
        var process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream("stdout\nstderr\n".getBytes(StandardCharsets.UTF_8)));
        when(process.waitFor()).thenReturn(7);
        doReturn(process).when(controller).start(any());
        var result = MockMvcBuilders.standaloneSetup(controller).build()
                .perform(local(post("/api/root/publish-js")).header("Origin", "http://localhost:5002"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        var command = org.mockito.ArgumentCaptor.forClass(ProcessBuilder.class);
        verify(controller).start(command.capture());
        assertThat(command.getValue().command()).containsExactly("node", "scripts/typeser.mjs", "publish", "dev", "fixture_b.operations");
        assertThat(command.getValue().redirectErrorStream()).isTrue();
        assertThat(command.getValue().environment().get("TYPESER_APPS_FILE"))
                .isEqualTo(p.root.ApplicationRegistry.projectRoot().resolve("common-resources/typeser-demo-apps.json").toString());
        assertThat(result).contains("stdout\nstderr\n", "class=\"error\">Exit code: 7");
    }

    @Test
    void rejectsUnknownDuplicateOrExtraParametersAndUnavailableTargetsBeforeStarting() throws Exception {
        var controller = spy(new ControllerDevPublish());
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        for (var request : List.of(
                local(get("/api/root/publish-js")).param("command", "whoami"),
                local(get("/api/root/publish-js")).param("environment", "prod"),
                local(get("/api/root/publish-js")).param("application", "fixture_b.driver"),
                root(get("/api/root/publish-js")).param("environment", "unknown").param("application", "fixture_b.operations"),
                root(get("/api/root/publish-js")).param("environment", "dev").param("application", "fixture_b.operations;whoami"),
                root(get("/api/root/publish-js")).param("environment", "qa").param("application", "fixture_local.test"),
                root(get("/api/root/publish-js")).param("environment", "qa").param("application", "fixture_missing.dba"),
                root(get("/api/root/publish-js")).param("environment", "dev"))) {
            mvc.perform(request).andExpect(status().isBadRequest());
        }
        mvc.perform(local(post("/api/root/publish-js")).header("Origin", "http://localhost:5002")
                .param("args", "--dry-run")).andExpect(status().isBadRequest());
        verify(controller, never()).start(any());
    }

    @Test
    void allDeclaredPublishTargetsResolveWithoutAnHttpSuppliedCommandOrShell() throws Exception {
        var root = p.root.ApplicationRegistry.projectRoot();
        for (var environment : List.of("dev", "qa", "prod")) {
            var parameters = new LinkedMultiValueMap<String, String>();
            parameters.add("environment", environment);
            parameters.add("application", "fixture_b.operations");
            assertThat(ControllerDevPublish.command(root, parameters).command())
                    .containsExactly("node", "scripts/typeser.mjs", "publish", environment, "fixture_b.operations");
        }
    }

    @Test
    void configuratorPreviewsAndSubmitsSequentialConfigurationPublication() throws Exception {
        var controller = spy(new ControllerDevPublish());
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        var page = mvc.perform(root(get("/api/root/publish-js")).param("environment", "qa").param("application", "fixture_b.dba"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertThat(page).contains("publish qa --configuration fixture_b", "sequentially", "first error", "<li>fixture_b.operations</li>", "<li>fixture_b.driver</li>")
                .doesNotContain("<li>fixture_b.assets</li>", "<li>fixture_b.auth</li>", "<li>fixture_b.dba</li>");
        verify(controller, never()).start(any());
        var process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream("site one\nsite two\n".getBytes(StandardCharsets.UTF_8)));
        when(process.waitFor()).thenReturn(0);
        doReturn(process).when(controller).start(any());
        var result = mvc.perform(root(post("/api/root/publish-js")).param("environment", "qa").param("application", "fixture_b.dba")
                .header("Origin", "http://localhost:5002"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        var command = org.mockito.ArgumentCaptor.forClass(ProcessBuilder.class);
        verify(controller).start(command.capture());
        assertThat(command.getValue().command()).containsExactly("node", "scripts/typeser.mjs", "publish", "qa", "--configuration", "fixture_b");
        assertThat(result).contains("site one\nsite two\n", "Exit code: 0");
    }

    @Test
    void configurationTargetsRespectEnvironmentAndExcludeInfrastructure() throws Exception {
        var registry = p.root.ApplicationRegistry.parse(p.root.ApplicationRegistryTests.registryFixture());
        var qa = ControllerDevPublish.configurationApplications(registry, "qa", "fixture_b");
        var prod = ControllerDevPublish.configurationApplications(registry, "prod", "fixture_b");
        assertThat(qa).contains("fixture_b.driver", "fixture_b.operations").doesNotContain("fixture_b.assets", "fixture_b.auth", "fixture_b.dba");
        assertThat(prod).contains("fixture_b.driver", "fixture_b.operations").doesNotContain("fixture_b.assets", "fixture_b.auth", "fixture_b.dba");
        for (var key : prod) assertThat(registry.applications().get(key).schema()).isEqualTo("fixture_b");
    }

    @Test
    void rejectsRemotePortsCrossSiteAndForgedSubmissionBeforeStarting() throws Exception {
        var controller = spy(new ControllerDevPublish());
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        for (var request : List.of(
                local(get("/api/root/publish-js")).with(r -> {r.setLocalPort(5012); return r;}),
                local(get("/api/root/publish-js")).with(r -> {r.setRemoteAddr("192.168.1.47"); return r;}),
                local(get("/api/root/publish-js")).with(r -> {r.setServerName("attacker.example"); return r;}),
                local(get("/api/root/publish-js")).header("Sec-Fetch-Site", "cross-site"),
                local(get("/api/root/publish-js")).header("Sec-Purpose", "prefetch"),
                local(post("/api/root/publish-js")),
                local(post("/api/root/publish-js")).header("Origin", "https://attacker.example"))) {
            mvc.perform(request).andExpect(status().isForbidden());
        }
        verify(controller, never()).start(any());
    }

    @Test
    void logIsFlushedBeforeCompletionEscapesHtmlAndIsNotTruncated() throws Exception {
        var response = new MockHttpServletResponse();
        var first = "first chunk <script>alert(1)</script>\n";
        var rest = "Полный лог & stderr\n".repeat(5000);
        var process = mock(Process.class);
        when(process.waitFor()).thenReturn(0);
        when(process.getInputStream()).thenReturn(new InputStream() {
            private final InputStream initial = new ByteArrayInputStream(first.getBytes(StandardCharsets.UTF_8));
            private final InputStream remaining = new ByteArrayInputStream(rest.getBytes(StandardCharsets.UTF_8));
            @Override public int read() { throw new AssertionError("Reader must use bulk reads"); }
            @Override public int read(byte[] buffer, int offset, int length) throws java.io.IOException {
                int count = initial.read(buffer, offset, length);
                if (count != -1) return count;
                assertThat(response.getContentAsString(StandardCharsets.UTF_8)).contains("first chunk &lt;script&gt;");
                return remaining.read(buffer, offset, length);
            }
        });
        ControllerDevPublish.stream(process, response, "node scripts/typeser.mjs publish dev fixture_b.operations");
        assertThat(response.getContentAsString(StandardCharsets.UTF_8))
                .contains(rest.replace("&", "&amp;"), "class=\"ok\">Exit code: 0", "new MutationObserver", "window.scrollTo(0, document.documentElement.scrollHeight)")
                .doesNotContain("<script>");
        assertThat(response.getHeader("Content-Security-Policy")).contains("script-src 'nonce-");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "local_prod", "local_qa", "qa", "prod", "dev,qa", "dev,prod", "dev,local_prod", "dev,local_qa"})
    void otherProfilesHaveNeitherPageNorExecutionEndpoint(String profiles) {
        runner(profiles).run(context -> {
            assertThat(context).doesNotHaveBean(ControllerDevPublish.class);
            assertThat(context).doesNotHaveBean(ControllerDevJsSourceStatus.class);
            var mvc = MockMvcBuilders.webAppContextSetup(context).build();
            mvc.perform(local(get("/api/root/publish-js"))).andExpect(status().isNotFound());
            mvc.perform(local(post("/api/root/publish-js"))).andExpect(status().isNotFound());
            mvc.perform(local(get("/api/root/js-source-status"))).andExpect(status().isNotFound());
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"qa", "prod"})
    void confirmationUsesTheDetachedManifestForBothCommandAndSiteList(String stage) throws Exception {
        var root = p.root.ApplicationRegistry.projectRoot();
        var manifest = java.nio.file.Files.readString(root.resolve("common-resources/typeser-demo-apps.json"));
        java.nio.file.Files.writeString(root.resolve(stage + ".json"), manifest.replace("fixture_b", "detached_only"));
        java.nio.file.Files.writeString(root.resolve("publish-" + stage + ".mjs"), "// fixture");
        runner("dev").withPropertyValues("typeser.deployment." + stage + ".manifest=" + stage + ".json",
                "typeser.deployment." + stage + ".publisher=publish-" + stage + ".mjs").run(context -> {
            var mvc = MockMvcBuilders.webAppContextSetup(context).build();
            var page = mvc.perform(root(get("/api/root/publish-js")).param("environment", stage)
                            .param("application", "detached_only.dba"))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
            assertThat(page).contains("publish-" + stage + ".mjs publish " + stage + " --configuration detached_only", "<li>detached_only.driver</li>")
                    .doesNotContain("<li>detached_only.auth</li>", "<li>detached_only.assets</li>");
            mvc.perform(root(get("/api/root/publish-js")).param("environment", stage)
                    .param("application", "fixture_b.driver")).andExpect(status().isBadRequest());
        });
    }

    @Test
    void devRegistersTheConfirmationPage() {
        runner("dev").run(context -> {
            assertThat(context).hasSingleBean(ControllerDevPublish.class);
            MockMvcBuilders.webAppContextSetup(context).build()
                    .perform(local(get("/api/root/publish-js"))).andExpect(status().isOk());
        });
    }

    private WebApplicationContextRunner runner(String profiles) {
        return new WebApplicationContextRunner()
                .withInitializer(context -> context.getEnvironment().setActiveProfiles(profiles.isEmpty() ? new String[0] : profiles.split(",")))
                .withUserConfiguration(MvcConfiguration.class, ControllerDevPublish.class, ControllerDevJsSourceStatus.class);
    }

    private MockHttpServletRequestBuilder local(MockHttpServletRequestBuilder request) {
        return root(request).param("environment", "dev").param("application", "fixture_b.operations");
    }

    private MockHttpServletRequestBuilder root(MockHttpServletRequestBuilder request) {
        var root = new EntityRootEntryPoint(); root.setId(0);
        return request.requestAttr("entryPoint", root).with(r -> {
            r.setLocalPort(5002); r.setServerName("localhost"); r.setRemoteAddr("127.0.0.1"); return r;
        });
    }

    @Configuration(proxyBeanMethods = false)
    @EnableWebMvc
    static class MvcConfiguration {}
}
