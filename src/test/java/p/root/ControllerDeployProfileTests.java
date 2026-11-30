package p.root;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import p.App;
import tools.jackson.databind.ObjectMapper;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ControllerDeployProfileTests {
    @ParameterizedTest
    @ValueSource(strings = {"dev", "local_prod", "local_qa"})
    void authoringProfilesRegisterAllDeploymentEndpointsAndRequireTheToken(String profiles) {
        runner(profiles).run(context -> {
            assertThat(context).hasNotFailed().hasSingleBean(ControllerDeploy.class);
            var mvc = MockMvcBuilders.webAppContextSetup(context).build();
            assertDeploymentStatus(mvc, "incorrect-token", 401);
            verify(context.getBean(JdbcTemplate.class)).afterPropertiesSet();
            verify(context.getBean(App.AppCtx.class)).setApplicationContext(context.getSourceApplicationContext());
            verifyNoMoreInteractions(context.getBean(EntityRootEntryPointRepo.class),
                    context.getBean(JdbcTemplate.class), context.getBean(App.AppCtx.class));
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "default", "test", "prod", "qa",
            "prod,dev", "prod,local_prod", "prod,local_qa",
            "qa,dev", "qa,local_prod", "qa,local_qa"})
    void otherProfilesHaveNoDeploymentControllerOrEndpointsEvenWithTheCorrectToken(String profiles) {
        runner(profiles).run(context -> {
            assertThat(context).hasNotFailed().doesNotHaveBean(ControllerDeploy.class);
            var mvc = MockMvcBuilders.webAppContextSetup(context).build();
            assertDeploymentStatus(mvc, "profile-test-token", 404);
            verify(context.getBean(JdbcTemplate.class)).afterPropertiesSet();
            verify(context.getBean(App.AppCtx.class)).setApplicationContext(context.getSourceApplicationContext());
            verifyNoMoreInteractions(context.getBean(EntityRootEntryPointRepo.class),
                    context.getBean(JdbcTemplate.class), context.getBean(App.AppCtx.class));
        });
    }

    private WebApplicationContextRunner runner(String profiles) {
        return new WebApplicationContextRunner()
                .withInitializer(context -> context.getEnvironment().setActiveProfiles(
                        profiles.isEmpty() ? new String[0] : profiles.split(",")))
                .withPropertyValues("auth.deploy-secret=profile-test-token")
                .withUserConfiguration(MvcConfiguration.class, ControllerDeploy.class)
                .withBean(EntityRootEntryPointRepo.class, () -> mock(EntityRootEntryPointRepo.class))
                .withBean(JdbcTemplate.class, () -> mock(JdbcTemplate.class))
                .withBean(App.AppCtx.class, () -> mock(App.AppCtx.class))
                .withBean(ObjectMapper.class, ObjectMapper::new);
    }

    private void assertDeploymentStatus(MockMvc mvc, String token, int expectedStatus) throws Exception {
        var root = new EntityRootEntryPoint();
        root.setId(0);
        for (var request : List.of(
                get("/api/root/environment"),
                get("/api/root/deploy-state").param("id", "5110"),
                post("/api/root/deploy-js").param("id", "5110")
                        .param("uid", "510fa767-52eb-4c10-9fdc-8d95938f459a")
                        .contentType(MediaType.APPLICATION_OCTET_STREAM))) {
            mvc.perform(request.header("X-Deploy-Token", token).requestAttr("entryPoint", root))
                    .andExpect(status().is(expectedStatus));
        }
    }

    @Configuration(proxyBeanMethods = false)
    @EnableWebMvc
    static class MvcConfiguration {}
}
