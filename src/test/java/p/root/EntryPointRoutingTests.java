package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.spy;

class EntryPointRoutingTests {
    @Test
    void openAiUsesTheSamePortsProxyAndBrowserAuthenticationAsAnyOrdinarySite() {
        var point = point(4430, "https://qa-open-ai.fixture.example.test");
        point.setRequestMode(Enums.RequestMode.www); point.setSiteId((byte) 2);
        point.validate();
        assertThat(point.javaPorts()).containsExactly(4431, 4432);
        assertThat(point.proxyPort(4431)).isEqualTo(4430);
        assertThat(point.acceptsAuthenticationOrigin("https://qa-open-ai.fixture.example.test")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:4431")).isTrue();
        assertThat(EntryPointRouting.resolve(List.of(point), true, 5020, "https://qa-open-ai.fixture.example.test", 5020)).isSameAs(point);
        assertThat(EntryPointRouting.resolve(List.of(point), false, 4431, null, 5000)).isSameAs(point);
    }
    @Test
    void idIsThePortAndSchemaAndSiteAreExplicit() {
        var point = point(5210, null);
        point.setSiteId((byte) 7);
        point.validate();
        assertThat(point.getSchema().getId()).isEqualTo("public");
        assertThat(point.javaPorts()).containsExactly(5211, 5212);
        assertThat(point.proxyPort(5211)).isEqualTo(5210);
        assertThat(point.proxyPort(5212)).isNull();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5211")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5212")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:4211")).isFalse();
        point.setId(4210);
        assertThat(point.javaPorts()).containsExactly(4211, 4212);
        point.setSiteId((byte) 8);
        assertThatThrownBy(point::validate).isInstanceOf(IllegalStateException.class).hasMessageContaining("site (1..7)");
        point.setSiteId((byte) 7);
        point.setId(21);
        assertThatThrownBy(point::validate).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void rootPortIsIndependentOfRegisteredApplicationPorts() {
        var root = new EntityRootEntryPoint();
        root.setId(0);
        assertThat(root.javaPorts()).isEmpty();
        assertThat(EntryPointRouting.resolve(List.of(root), false, 5001, null, 5001)).isSameAs(root);
        assertThat(EntryPointRouting.resolve(List.of(root), false, 5000, null, 5001)).isNull();
        assertThat(EntryPointRouting.resolve(List.of(root), false, 5000, null, 5000)).isSameAs(root);
    }

    @Test
    void portModeIgnoresOriginAndRetainsProxyPort() {
        var point = point(4110, "https://fixture.example.test");
        assertThat(EntryPointRouting.resolve(List.of(point), false, 4111, "https://unknown.example", 5000))
                .isSameAs(point);
        assertThat(point.proxyPort(4111)).isEqualTo(4110);
    }

    @Test
    void protectedModeUsesNormalizedOriginAndIgnoresPhysicalPort() {
        var point = point(4110, "https://fixture.example.test");
        assertThat(EntryPointRouting.resolve(List.of(point), true, 5000, "HTTPS://FIXTURE.EXAMPLE.TEST/", 5000))
                .isSameAs(point);
        assertThat(EntryPointRouting.resolve(List.of(point), true, 4112, "https://unknown.example", 5000))
                .isNull();
        assertThat(EntryPointRouting.resolve(List.of(point), true, 5000, null, 5000)).isNull();
    }

    @Test
    void duplicateNormalizedOriginsFailFast() {
        assertThatThrownBy(() -> EntryPointRouting.validateOrigins(List.of(
                point(4110, "https://fixture.example.test"), point(4120, "HTTPS://FIXTURE.EXAMPLE.TEST/"))))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Duplicate active entry-point origin");
    }

    @Test
    void authenticationUsesTheSingleNormalizedExternalOrigin() {
        var point = point(5210, "HTTPS://APP.EXAMPLE:443/");
        assertThat(point.acceptsAuthenticationOrigin("https://app.example")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("HTTPS://APP.EXAMPLE:443/")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("https://other.example")).isFalse();
        assertThat(point.acceptsAuthenticationOrigin("http://app.example")).isFalse();
        assertThat(point.acceptsAuthenticationOrigin("https://app.example:8443")).isFalse();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5211")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5212")).isTrue();
    }

    @Test
    void absentExternalOriginAdmitsOnlyTheRegisteredLocalPorts() {
        var point = point(5210, null);
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5211")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5212")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("https://app.example")).isFalse();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5210")).isFalse();
        assertThat(point.acceptsAuthenticationOrigin("https://localhost:5211")).isFalse();
        point.setRequestMode(Enums.RequestMode.dba);
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5211")).isTrue();
        assertThat(point.acceptsAuthenticationOrigin("http://localhost:5212")).isFalse();
    }

    @Test
    void rootAndAuthEntriesCannotReceiveApplicationAuthentication() {
        var root = new EntityRootEntryPoint();
        root.setId(0);
        root.setOrigin("https://deploy.example");
        assertThat(root.acceptsAuthenticationOrigin("https://deploy.example")).isFalse();
        var auth = point(5190, "https://auth.example");
        auth.setRequestMode(Enums.RequestMode.auth);
        assertThat(auth.acceptsAuthenticationOrigin("https://auth.example")).isFalse();
        assertThat(auth.acceptsAuthenticationOrigin("http://localhost:5191")).isFalse();
        assertThat(auth.acceptsAuthenticationOrigin("http://localhost:5192")).isFalse();
    }

    @Test void navigationUsesOnlyActiveSelectedBrowserEntriesOfTheSameSchema() throws Exception {
        var current = destination(5210, 2, Enums.RequestMode.corp, "HTTPS://APP.EXAMPLE:443/");
        current.setSecret(java.util.UUID.randomUUID());
        var portal = destination(5310, 3, Enums.RequestMode.www, "https://portal.example");
        var deleted = destination(5410, 4, Enums.RequestMode.www, "https://deleted.example"); deleted.setDeleted(true);
        var foreign = destination(5510, 5, Enums.RequestMode.corp, "https://foreign.example"); foreign.getSchema().setId("foreign_fixture");
        var root = new EntityRootEntryPoint(); root.setId(0); root.setDeleted(false);
        var request = navigationRequest(5000, true);
        request.addHeader("Host", "attacker.example"); request.addHeader("Origin", "https://attacker.example");
        request.addHeader("Forwarded", "host=attacker.example;proto=http"); request.addHeader("X-R1-Origin", "https://attacker.example");
        var result = EntryPointRouting.applicationSites(current, request, List.of(portal, foreign, deleted, root,
                destination(5110, 1, Enums.RequestMode.auth, null), destination(5120, 1, Enums.RequestMode.dba, null),
                destination(5130, 6, Enums.RequestMode.dev, null), current));
        assertThat(result).containsExactly(
                new EntryPointRouting.ApplicationSite(2, Enums.RequestMode.corp, "https://app.example/"),
                new EntryPointRouting.ApplicationSite(3, Enums.RequestMode.www, "https://portal.example/"));
        var mapper = new tools.jackson.databind.ObjectMapper();
        var wire = mapper.readValue(mapper.writeValueAsString(result), List.class);
        for (var row : wire) assertThat(((java.util.Map<?, ?>) row).keySet())
                .isEqualTo(java.util.Set.of("site_id", "request_mode", "url"));
        assertThat(mapper.writeValueAsString(result)).doesNotContain(current.getSecret().toString(), "schema", "auth", "source");
    }

    @Test void navigationPreservesLocalProxyAndBundledChannelsWithoutExternalOrigins() {
        var current = destination(5210, 2, Enums.RequestMode.corp, null);
        var portal = destination(5310, 3, Enums.RequestMode.www, null);
        assertThat(EntryPointRouting.applicationSites(current, navigationRequest(5211, false), List.of(portal, current)))
                .containsExactly(new EntryPointRouting.ApplicationSite(2, Enums.RequestMode.corp, "http://localhost:5211/"),
                        new EntryPointRouting.ApplicationSite(3, Enums.RequestMode.www, "http://localhost:5311/"));
        assertThat(EntryPointRouting.applicationSites(current, navigationRequest(5212, false), List.of(portal, current)))
                .containsExactly(new EntryPointRouting.ApplicationSite(2, Enums.RequestMode.corp, "http://localhost:5212/"),
                        new EntryPointRouting.ApplicationSite(3, Enums.RequestMode.www, "http://localhost:5312/"));
    }

    @Test void externalNavigationOmitsLocalOnlyDestinationsWithoutFallback() {
        var current = destination(5210, 2, Enums.RequestMode.corp, "https://app.example");
        assertThat(EntryPointRouting.applicationSites(current, navigationRequest(5000, true), List.of(current,
                destination(5310, 3, Enums.RequestMode.www, null))))
                .containsExactly(new EntryPointRouting.ApplicationSite(2, Enums.RequestMode.corp, "https://app.example/"));
    }

    @Test void duplicateSiteModeDestinationsRemainDeterministicAndVisibleToTheClient() {
        var first = destination(5210, 2, Enums.RequestMode.corp, "https://first.example");
        var second = destination(5220, 2, Enums.RequestMode.corp, "https://second.example");
        var request = navigationRequest(5211, false);
        var result = EntryPointRouting.applicationSites(first, request, List.of(second, first));
        assertThat(result).containsExactly(new EntryPointRouting.ApplicationSite(2, Enums.RequestMode.corp, "http://localhost:5211/"),
                new EntryPointRouting.ApplicationSite(2, Enums.RequestMode.corp, "http://localhost:5221/"));
        assertThat(EntryPointRouting.applicationSites(first, request, List.of(first, second))).isEqualTo(result);
    }

    @Test void navigationRejectsInvalidCurrentChannelsDespiteSpoofedHeaders() {
        var current = destination(5210, 2, Enums.RequestMode.corp, "https://app.example");
        var request = navigationRequest(80, false); request.addHeader("Origin", "http://localhost:5211");
        request.addHeader("X-R1-Origin", "https://app.example"); request.addHeader("Forwarded", "host=app.example;proto=https");
        assertThatThrownBy(() -> EntryPointRouting.applicationSites(current, request, List.of(current)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Request port");
        assertThatThrownBy(() -> EntryPointRouting.applicationSites(null, request, List.of(current)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("application entry");
        var root = new EntityRootEntryPoint(); root.setId(0);
        assertThatThrownBy(() -> EntryPointRouting.applicationSites(root, request, List.of(current)))
                .isInstanceOf(IllegalArgumentException.class);
        current.setOrigin(null);
        assertThatThrownBy(() -> EntryPointRouting.applicationSites(current, navigationRequest(5211, true), List.of(current)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("Origin");
    }

    @Test void navigationRejectsMissingAmbiguousAndInvalidTargetChannelMappings() {
        var current = destination(5210, 2, Enums.RequestMode.corp, null);
        var target = spy(destination(5310, 3, Enums.RequestMode.www, null));
        doReturn(5310).when(target).proxyPort(5312);
        assertThatThrownBy(() -> EntryPointRouting.applicationSites(current, navigationRequest(5211, false), List.of(target)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("delivery channel");
        doReturn(List.of(5311)).when(target).javaPorts();
        assertThatThrownBy(() -> EntryPointRouting.applicationSites(current, navigationRequest(5212, false), List.of(target)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("delivery channel");
        doReturn(List.of(65536)).when(target).javaPorts();
        assertThatThrownBy(() -> EntryPointRouting.applicationSites(current, navigationRequest(5212, false), List.of(target)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("delivery channel");
        var invalid = destination(21, 3, Enums.RequestMode.www, null);
        assertThatThrownBy(() -> EntryPointRouting.applicationSites(current, navigationRequest(5212, false), List.of(invalid)))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("port base");
    }

    private MockHttpServletRequest navigationRequest(int port, boolean secure) {
        var request = new MockHttpServletRequest(); request.setLocalPort(port); request.setAttribute("isServerSecure", secure); return request;
    }

    private EntityRootEntryPoint destination(int id, int site, Enums.RequestMode mode, String origin) {
        var point = point(id, origin); point.setSiteId((byte) site); point.setRequestMode(mode); return point;
    }

    private static EntityRootEntryPoint point(int id, String origin) {
        var schema = new EntitySchema();
        schema.setId("public");
        schema.setLocalNumber(1);
        schema.setAuthOrigin("https://auth.fixture.example.test");
        var point = new EntityRootEntryPoint();
        point.setId(id);
        point.setSiteId((byte) 1);
        point.setSchema(schema);
        point.setRequestMode(Enums.RequestMode.www);
        point.setDeleted(false);
        point.setOrigin(origin);
        return point;
    }
}
