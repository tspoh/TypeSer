package p.dev;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import p.root.EntityRootEntryPoint;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ControllerDevJavaDeploymentTests {
    private String previousProjectRoot;
    private String previousDeploymentScript;
    private String previousDeploymentEnabled;
    @org.junit.jupiter.api.BeforeEach
    void sourceRoot(@org.junit.jupiter.api.io.TempDir Path directory) throws Exception {
        previousProjectRoot = System.getProperty("typeser.project-root");
        previousDeploymentScript = System.getProperty("typeser.java-deployment.script");
        previousDeploymentEnabled = System.getProperty("typeser.java-deployment.enabled");
        System.setProperty("typeser.java-deployment.enabled", "true");
        java.nio.file.Files.writeString(directory.resolve("fixture-deploy.ps1"), "throw 'Inert test fixture'");
        System.setProperty("typeser.java-deployment.script", "fixture-deploy.ps1");
        System.setProperty("typeser.project-root", p.root.ApplicationRegistryTests.prepareSourceRoot(directory).toString());
    }
    @org.junit.jupiter.api.AfterEach
    void restoreRoot() { System.setProperty("typeser.project-root", previousProjectRoot);
        if (previousDeploymentEnabled == null) System.clearProperty("typeser.java-deployment.enabled"); else System.setProperty("typeser.java-deployment.enabled", previousDeploymentEnabled);
        if (previousDeploymentScript == null) System.clearProperty("typeser.java-deployment.script"); else System.setProperty("typeser.java-deployment.script", previousDeploymentScript); }

    @Test
    void getAndHeadPreviewBothTargetsWithoutLaunchingDeployment() throws Exception {
        var controller = spy(new ControllerDevJavaDeployment());
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        for (var environment : List.of("qa", "prod")) {
            var page = mvc.perform(root(get("/api/root/redeploy-java")).param("environment", environment))
                    .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                    .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
            assertThat(page).contains("<button type=\"submit\">Redeploy</button>", "method=\"post\"",
                    "name=\"action\" value=\"tests-redeploy\">Tests + Redeploy</button>",
                    "fixture-deploy.ps1 " + environment, "target=\"deployment-log\"");
            mvc.perform(root(head("/api/root/redeploy-java")).param("environment", environment)).andExpect(status().isOk());
        }
        mvc.perform(root(get("/api/root/deployment-host"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.name").isNotEmpty());
        verify(controller, never()).start(any());
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void postStartsFixedCommandAndStreamsEscapedLog(boolean withTests) throws Exception {
        var controller = spy(new ControllerDevJavaDeployment());
        var process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream("build <ok>\n".getBytes(StandardCharsets.UTF_8)));
        when(process.waitFor()).thenReturn(0);
        doReturn(process).when(controller).start(any());
        var request = root(post("/api/root/redeploy-java")).param("environment", "qa").header("Origin", "http://localhost:5002");
        if (withTests) request.param("action", "tests-redeploy");
        var body = MockMvcBuilders.standaloneSetup(controller).build()
                .perform(request)
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        var command = org.mockito.ArgumentCaptor.forClass(ProcessBuilder.class);
        verify(controller).start(command.capture());
        var expected = new java.util.ArrayList<>(List.of("pwsh", "-NoProfile", "-NonInteractive", "-File", p.root.ApplicationRegistry.projectRoot().resolve("fixture-deploy.ps1").toString(), "qa"));
        if (withTests) expected.add("tests-redeploy");
        assertThat(command.getValue().command()).containsExactlyElementsOf(expected);
        assertThat(command.getValue().environment()).doesNotContainKey("TYPESER_APPS_FILE");
        assertThat(body).contains("Java deployment log", "build &lt;ok&gt;", "Exit code: 0", "window.scrollTo");
    }

    @Test
    void invalidSelectionsAndRemoteRequestsNeverLaunchDeployment() throws Exception {
        var controller = spy(new ControllerDevJavaDeployment());
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        for (var request : List.of(
                root(get("/api/root/redeploy-java")),
                root(get("/api/root/redeploy-java")).param("environment", "dev"),
                root(get("/api/root/redeploy-java")).param("environment", "qa;whoami"),
                root(get("/api/root/redeploy-java")).param("environment", "qa", "prod"),
                root(get("/api/root/redeploy-java")).param("environment", "qa").param("command", "whoami"),
                root(get("/api/root/redeploy-java")).param("environment", "qa").param("action", "test;whoami"),
                root(get("/api/root/redeploy-java")).param("environment", "qa").param("action", "tests-redeploy", "tests-redeploy"),
                root(post("/api/root/redeploy-java")).param("environment", "prod").param("port", "5002").header("Origin", "http://localhost:5002"))) {
            mvc.perform(request).andExpect(status().isBadRequest());
        }
        for (var request : List.of(
                root(post("/api/root/redeploy-java")).param("environment", "qa"),
                root(post("/api/root/redeploy-java")).param("environment", "qa").header("Origin", "https://example.com"),
                root(get("/api/root/redeploy-java")).param("environment", "qa").header("Sec-Fetch-Site", "cross-site"),
                root(get("/api/root/redeploy-java")).param("environment", "qa").header("Sec-Purpose", "prefetch"),
                root(get("/api/root/deployment-host")).with(r -> {r.setLocalPort(5012); return r;}),
                root(get("/api/root/deployment-host")).with(r -> {r.setRemoteAddr("192.168.1.47"); return r;}))) {
            mvc.perform(request).andExpect(status().isForbidden());
        }
        verify(controller, never()).start(any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "local_prod", "local_qa", "qa", "prod", "dev,qa", "dev,prod", "dev,local_prod", "dev,local_qa"})
    void deploymentEndpointsAreAbsentOutsideDev(String profiles) {
        new WebApplicationContextRunner()
                .withInitializer(context -> context.getEnvironment().setActiveProfiles(profiles.isEmpty() ? new String[0] : profiles.split(",")))
                .withUserConfiguration(MvcConfiguration.class, ControllerDevJavaDeployment.class)
                .run(context -> {
                    assertThat(context).doesNotHaveBean(ControllerDevJavaDeployment.class);
                    var mvc = MockMvcBuilders.webAppContextSetup(context).build();
                    mvc.perform(root(get("/api/root/redeploy-java"))).andExpect(status().isNotFound());
                    mvc.perform(root(post("/api/root/redeploy-java"))).andExpect(status().isNotFound());
                    mvc.perform(root(get("/api/root/deployment-host"))).andExpect(status().isNotFound());
                });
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
