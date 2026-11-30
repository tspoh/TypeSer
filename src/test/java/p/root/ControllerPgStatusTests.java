package p.root;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Bean;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.*;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ControllerPgStatusTests {
    @ParameterizedTest @ValueSource(strings = {"dev", "local_prod", "local_qa"})
    void localProfilesHaveAnOpenReadOnlyRoute(String profile) throws Exception {
        runner(profile).run(context -> {
            assertThat(context).hasSingleBean(ControllerPgStatus.class);
            var store = context.getBean(PgPublicationSnapshots.class);
            when(store.status()).thenReturn(new PgPublicationSnapshots.Status(Map.of()));
            var mvc = MockMvcBuilders.webAppContextSetup(context).build();
            mvc.perform(get("/api/pg-status")).andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"));
            mvc.perform(head("/api/pg-status")).andExpect(status().isOk());
            mvc.perform(post("/api/pg-status")).andExpect(status().isMethodNotAllowed());
        });
        for (var method : new String[]{"GET", "HEAD"}) {
            var filter = filter(profile); var request = new MockHttpServletRequest(method, "/api/pg-status");
            var response = new MockHttpServletResponse(); var chain = new MockFilterChain();
            filter.doFilter(request, response, chain);
            assertThat(chain.getRequest()).isSameAs(request);
            assertThat(response.getHeader("Access-Control-Allow-Origin")).isEqualTo("*");
        }
        for (var request : new MockHttpServletRequest[]{new MockHttpServletRequest("POST", "/api/pg-status"), new MockHttpServletRequest("GET", "/api/pg-status/"), new MockHttpServletRequest("GET", "/api/pg-status/extra")}) {
            var response = new MockHttpServletResponse(); var chain = new MockFilterChain();
            filter(profile).doFilter(request, response, chain);
            assertThat(response.getStatus()).isEqualTo(401); assertThat(chain.getRequest()).isNull();
        }
    }

    @ParameterizedTest @ValueSource(strings = {"", "test", "prod", "qa", "dev,prod", "local_qa,qa", "local_prod,qa", "dev,qa", "local_prod,prod", "local_qa,prod"})
    void runtimeAndMixedProfilesHaveNoControllerOrPublicBypass(String profiles) throws Exception {
        runner(profiles).run(context -> {
            assertThat(context).doesNotHaveBean(ControllerPgStatus.class);
            MockMvcBuilders.webAppContextSetup(context).build().perform(get("/api/pg-status")).andExpect(status().isNotFound());
        });
        var response = new MockHttpServletResponse(); var chain = new MockFilterChain();
        filter(profiles).doFilter(new MockHttpServletRequest("GET", "/api/pg-status"), response, chain);
        assertThat(response.getStatus()).isEqualTo(401); assertThat(chain.getRequest()).isNull();
    }

    private ConfigRoot filter(String profiles) {
        var result = new ConfigRoot(); result.authSecret = "must-not-be-needed";
        var environment = new MockEnvironment(); environment.setActiveProfiles(profiles.isEmpty() ? new String[0] : profiles.split(","));
        result.environment = environment; return result;
    }
    private WebApplicationContextRunner runner(String profiles) {
        return new WebApplicationContextRunner().withInitializer(c -> c.getEnvironment().setActiveProfiles(profiles.isEmpty() ? new String[0] : profiles.split(",")))
                .withUserConfiguration(Mvc.class, ControllerPgStatus.class);
    }
    @Configuration(proxyBeanMethods = false) @EnableWebMvc static class Mvc {
        @Bean PgPublicationSnapshots snapshots() { return mock(PgPublicationSnapshots.class); }
    }
}
