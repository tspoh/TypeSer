package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.io.ClassPathResource;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import static org.assertj.core.api.Assertions.assertThat;

class LocalProdProfileTests {
    @Test
    void controlledSourceControllerIsEnabledOnlyForLocalAuthoringProfiles() {
        for (var profile : new String[]{"dev", "local_prod", "local_qa", "default", "prod", "qa"}) {
            try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
                context.getEnvironment().setActiveProfiles(profile);
                context.registerBean(p.App.AppCtx.class,
                        () -> org.mockito.Mockito.mock(p.App.AppCtx.class));
                context.registerBean(javax.sql.DataSource.class,
                        () -> org.mockito.Mockito.mock(javax.sql.DataSource.class));
                context.register(p.dev.ControllerDevFileReplacement.class);
                context.refresh();
                assertThat(context.getBeansOfType(p.dev.ControllerDevFileReplacement.class)).hasSize(
                        profile.equals("dev") || profile.equals("local_prod") || profile.equals("local_qa") ? 1 : 0);
            }
        }
    }

    @Test
    void quickLoginResolverIsEnabledOnlyForExplicitLocalProfiles() {
        for (var profile : new String[]{"dev", "local_prod", "local_qa", "default", "prod", "qa"}) {
            try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
                context.getEnvironment().setActiveProfiles(profile);
                context.registerBean(org.springframework.jdbc.core.JdbcTemplate.class,
                        () -> org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class));
                context.registerBean(CServicePgAuth.class, () -> org.mockito.Mockito.mock(CServicePgAuth.class));
                context.register(p.dev.CServiceDevAuthResolver.class);
                context.refresh();
                assertThat(context.getBeansOfType(DevAuthResolver.class)).hasSize(
                        profile.equals("dev") || profile.equals("local_prod") || profile.equals("local_qa") ? 1 : 0);
            }
        }
    }

    @Test
    void debugAuthEndpointIsAdmittedOnlyByLocalAuthoringProfiles() {
        for (var profile : new String[]{"dev", "local_prod", "local_qa", "default", "prod", "qa"}) {
            try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
                context.getEnvironment().setActiveProfiles(profile);
                context.registerBean(org.springframework.jdbc.core.JdbcTemplate.class,
                        () -> org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class));
                context.registerBean(CServicePgAuth.class, () -> org.mockito.Mockito.mock(CServicePgAuth.class));
                context.register(p.dev.CServiceDevAuthResolver.class);
                context.refresh();
                var application = new EntityRootEntryPoint();
                application.setId(5310);
                application.setRequestMode(Enums.RequestMode.www);
                application.setSiteId((byte) 1);
                var applicationSchema = new EntitySchema();
                applicationSchema.setId("fixture_c");
                applicationSchema.setLocalNumber(3);
                application.setSchema(applicationSchema);
                var auth = new EntityRootEntryPoint();
                auth.setId(5190);
                auth.setRequestMode(Enums.RequestMode.auth);
                auth.setSiteId((byte) 1);
                var authSchema = new EntitySchema();
                authSchema.setId("public");
                authSchema.setLocalNumber(1);
                auth.setSchema(authSchema);
                var controller = new ControllerAuth() {
                    @Override EntityRootEntryPoint getEntryPointByOrigin(String authMode, EntityRootEntryPoint portal, boolean secure) {
                        return application;
                    }
                    @Override String originFromAuthMode(String authMode) {
                        return "http://localhost:5311";
                    }
                };
                controller.devAuthResolver = context.getBeanProvider(DevAuthResolver.class);
                controller.pgAuth = org.mockito.Mockito.mock(CServicePgAuth.class);
                controller.browserSessions = org.mockito.Mockito.mock(BrowserSessionService.class);
                var servletRequest = new org.springframework.mock.web.MockHttpServletRequest();
                servletRequest.addHeader("Origin", "http://localhost:5191");
                if (profile.equals("dev") || profile.equals("local_prod") || profile.equals("local_qa")) {
                    org.mockito.Mockito.when(controller.pgAuth.call(org.mockito.ArgumentMatchers.any(),
                            org.mockito.ArgumentMatchers.eq(application)))
                            .thenReturn(java.util.Map.of("ok", 1));
                    assertThat(controller.apiDebugAuth(false, auth, "1", "unused", servletRequest, new org.springframework.mock.web.MockHttpServletResponse()))
                            .isEqualTo(java.util.Map.of("ok", 1));
                    org.mockito.Mockito.verify(controller.pgAuth).call(
                            org.mockito.ArgumentMatchers.argThat(request -> request.data() instanceof java.util.Map<?, ?> data
                                    && "debug".equals(data.get("vendor"))
                                    && "urn:r1:debug:localhost".equals(data.get("issuer"))
                                    && "1".equals(data.get("subject"))
                                    && "1@localhost".equals(data.get("email"))),
                            org.mockito.ArgumentMatchers.eq(application));
                } else {
                    assertThatThrownBy(() -> controller.apiDebugAuth(false, auth, "1", "unused", servletRequest, new org.springframework.mock.web.MockHttpServletResponse()))
                            .isInstanceOf(Errors.ErrorCritical.class)
                            .hasMessage("Debug authentication requires a local authoring Java profile");
                    org.mockito.Mockito.verifyNoInteractions(controller.pgAuth);
                }
            }
        }
    }

    @Test
    void debugLoginHttpRefusalsHaveNoCookieOrDatabaseCall() throws Exception {
        for (var profile : new String[]{"dev", "local_prod", "local_qa", "default", "prod", "qa"}) {
            var beans = new org.springframework.beans.factory.support.DefaultListableBeanFactory();
            if (profile.equals("dev") || profile.equals("local_prod") || profile.equals("local_qa")) {
                beans.registerSingleton("resolver", org.mockito.Mockito.mock(DevAuthResolver.class));
            }
            var controller = new ControllerAuth();
            controller.devAuthResolver = beans.getBeanProvider(DevAuthResolver.class);
            controller.pgAuth = org.mockito.Mockito.mock(CServicePgAuth.class);
            controller.browserSessions = org.mockito.Mockito.mock(BrowserSessionService.class);
            var auth = localAuthEntry();
            var adviceRequest = new org.springframework.mock.web.MockHttpServletRequest();
            adviceRequest.setAttribute("entryPoint", auth);
            var jdbc = org.mockito.Mockito.mock(org.springframework.jdbc.core.JdbcTemplate.class);
            var advice = org.mockito.Mockito.spy(new ConfigurationVersionAdvice(
                    jdbc, adviceRequest, new tools.jackson.databind.ObjectMapper()));
            var mvc = org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(controller)
                    .setControllerAdvice(advice).build();
            var response = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                            .post("/api/auth/oauth2/unused/debug").param("debug", "1")
                            .requestAttr("entryPoint", auth)
                            .requestAttr("isServerSecure", profile.equals("dev") || profile.equals("local_prod") || profile.equals("local_qa")))
                    .andReturn().getResponse();
            assertThat(response.getStatus()).isEqualTo(403);
            assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
            assertThat(response.getHeaders("Set-Cookie")).isEmpty();
            assertThat(response.getHeader("X-Configuration-Version")).isNull();
            assertThat(response.getContentAsByteArray()).isEmpty();
            org.mockito.Mockito.verifyNoInteractions(controller.pgAuth, controller.browserSessions, jdbc);
            org.mockito.Mockito.verify(advice, org.mockito.Mockito.never()).beforeBodyWrite(
                    org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any(),
                    org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any(),
                    org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any());
        }
    }

    @Test
    void authHttpHandlerPreservesUnexpectedFailures() throws Exception {
        var controller = new ControllerAuth() {
            @Override String originFromAuthMode(String authMode) {
                throw new Errors.ErrorCritical(Errors.ErrorCode.TODO, "Fixture invariant failure");
            }
        };
        var auth = localAuthEntry();
        var mvc = org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup(controller).build();
        assertThatThrownBy(() -> mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .post("/api/auth/oauth2/unused/context").header("Origin", "http://localhost:5191")
                        .requestAttr("entryPoint", auth).requestAttr("isServerSecure", false)))
                .hasRootCauseInstanceOf(Errors.ErrorCritical.class)
                .hasRootCauseMessage("Fixture invariant failure");
    }

    @Test
    void rootPortsComeFromRegistryAfterSpringProfileConfiguration(@TempDir Path directory) {
        for (var profile : java.util.Map.of("dev",5002,"local_prod",5012,"local_qa",5022,"prod",5010,"qa",5020).entrySet()) {
            configurationRunner(directory, profile.getKey())
                    .withInitializer(context -> ApplicationRegistry.configureEnvironment(context.getEnvironment()))
                    .run(context -> {
                        assertThat(context).hasNotFailed();
                        assertThat(context.getEnvironment().getProperty("spring.application.name")).isEqualTo("TypeSer");
                        assertThat(context.getEnvironment().getProperty("server.port", Integer.class)).isEqualTo(profile.getValue());
                    });
        }
    }

    @Test
    void localProdProfileUsesEnvironmentBackedDatabaseAndEnablesDevtools(@TempDir Path directory) throws Exception {
        Files.writeString(directory.resolve("application-local_prod.yml"), """
                spring.config.activate.on-profile: local_prod
                spring.datasource.url: "${DB_URL}"
                spring.datasource.username: "${DB_USER}"
                spring.datasource.password: "${DB_PASSWORD}"
                spring.devtools.restart.enabled: true
                pg-gateway.enabled: "${PG_GATEWAY_ENABLED:false}"
                """);
        configurationRunner(directory, "local_prod").withPropertyValues(
                "DB_URL=jdbc:postgresql://fixture.invalid:5432/fixture",
                "DB_USER=fixture-user", "DB_PASSWORD=fixture-password", "PG_GATEWAY_ENABLED=true")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    var environment = context.getEnvironment();
                    assertThat(environment.getActiveProfiles()).containsExactly("local_prod");
                    assertThat(environment.getProperty("spring.datasource.url"))
                            .isEqualTo("jdbc:postgresql://fixture.invalid:5432/fixture");
                    assertThat(environment.getProperty("spring.datasource.username")).isEqualTo("fixture-user");
                    assertThat(environment.getProperty("spring.datasource.password")).isEqualTo("fixture-password");
                    assertThat(environment.getProperty("spring.devtools.restart.enabled", Boolean.class)).isTrue();
                    assertThat(environment.getProperty("pg-gateway.enabled", Boolean.class)).isTrue();
                });
        configurationRunner(directory, "default").run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context.getEnvironment().getProperty("spring.devtools.restart.enabled", Boolean.class)).isTrue();
        });
        configurationRunner(directory, "default").withPropertyValues("SPRING_DEVTOOLS_RESTART_ENABLED=false")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context.getEnvironment().getProperty("spring.devtools.restart.enabled", Boolean.class)).isFalse();
                });
    }

    @Test
    void privateProfilesAreAbsentFromApplicationClasspath() {
        assertThat(new ClassPathResource("application.yml").exists()).isTrue();
        for (var profile : new String[]{"dev", "local_prod", "prod"}) {
            assertThat(new ClassPathResource("application-" + profile + ".yml").exists()).isFalse();
        }
    }

    private EntityRootEntryPoint localAuthEntry() {
        var schema = new EntitySchema();
        schema.setId("public");
        schema.setLocalNumber(1);
        var auth = new EntityRootEntryPoint();
        auth.setId(5190);
        auth.setSiteId((byte) 1);
        auth.setSchema(schema);
        auth.setRequestMode(Enums.RequestMode.auth);
        return auth;
    }

    private ApplicationContextRunner configurationRunner(Path directory, String profile) {
        return new ApplicationContextRunner().withInitializer(new ConfigDataApplicationContextInitializer())
                .withPropertyValues("r1.apps.file=" + ApplicationRegistryTests.fixturePath(),
                        "TYPESER_DATABASE_URL=jdbc:postgresql://fixture.invalid/fixture", "TYPESER_DATABASE_USER=fixture", "TYPESER_DATABASE_PASSWORD=fixture", "TYPESER_LOCAL_DIR=" + directory,
                        "spring.config.location=classpath:/application.yml",
                        "spring.config.additional-location=" + directory.toUri(), "spring.profiles.active=" + profile);
    }
}
