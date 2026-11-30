package p.root;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import p.App;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ControllerHealthStatusTests {
    @Test
    @SuppressWarnings("unchecked")
    void publicHealthContainsOnlyVersionsAndNumericApplicationIds() throws Exception {
        var schema = spy(new EntitySchema());
        schema.setId("fixture_local"); schema.setLocalNumber(1);
        doNothing().when(schema).select(any(Connection.class));
        var point = point(5110, schema, Enums.RequestMode.www);
        var auth = point(5190, schema, Enums.RequestMode.auth);
        var dba = point(5100, schema, Enums.RequestMode.dba);
        var root = new EntityRootEntryPoint(); root.setId(0);
        var appCtx = mock(App.AppCtx.class);
        var rootContext = new App.RootAppCtxVO(List.of(root, point, auth, dba));
        when(appCtx.root()).thenReturn(rootContext);
        var build = mock(JavaBuildInfo.class);
        when(build.version()).thenReturn("17");

        var connection = mock(Connection.class);
        var relations = mock(Statement.class);
        var relationResult = mock(ResultSet.class);
        when(connection.createStatement()).thenReturn(relations);
        when(relations.executeQuery(anyString())).thenReturn(relationResult);
        when(relationResult.next()).thenReturn(true);
        when(relationResult.getObject(1)).thenReturn("a_runtime_publication");
        when(relationResult.getObject(2)).thenReturn("a_runtime_site_publication");
        var publication = mock(PreparedStatement.class);
        var publicationResult = mock(ResultSet.class);
        when(connection.prepareStatement(anyString())).thenReturn(publication);
        when(publication.executeQuery()).thenReturn(publicationResult);
        when(publicationResult.next()).thenReturn(true);
        when(publicationResult.getString(1)).thenReturn("9007199254740993");
        when(publicationResult.getString(2)).thenReturn("7");
        when(publicationResult.getString(3)).thenReturn("9007199254740993");
        when(publicationResult.getObject(4, UUID.class)).thenReturn(UUID.fromString("8739b9af-78d3-4567-a331-70a051fd7241"));
        var provenance = mock(PreparedStatement.class);
        var provenanceResult = mock(ResultSet.class);
        when(connection.prepareStatement(org.mockito.ArgumentMatchers.startsWith("SELECT p.published_at"))).thenReturn(provenance);
        when(provenance.executeQuery()).thenReturn(provenanceResult);
        when(provenanceResult.next()).thenReturn(true);
        when(provenanceResult.getObject(1, java.time.OffsetDateTime.class)).thenReturn(java.time.OffsetDateTime.parse("2026-10-18T10:00:00Z"));
        when(provenanceResult.getString(2)).thenReturn("a".repeat(40));
        when(provenanceResult.getString(3)).thenReturn("a".repeat(40) + "+" + "b".repeat(40));
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.execute(any(ConnectionCallback.class))).thenAnswer(call ->
                ((ConnectionCallback<?>) call.getArgument(0)).doInConnection(connection));
        var controller = new ControllerHealthStatus(build, appCtx, jdbc);
        var filter = new ConfigRoot();
        filter.authSecret = "must-not-be-required-or-exposed";
        var mvc = MockMvcBuilders.standaloneSetup(controller).addFilters(filter).build();
        var result = mvc.perform(get("/api/health-status"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Access-Control-Allow-Origin", "*"))
                .andExpect(content().json("""
                        {"java":"17","apps":{
                            "5110":{"js":"7","pg":"9007199254740993","jsPg":"9007199254740993","ready":true,"publishedAt":"2026-10-18T10:00:00Z","gitSha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","solutionGitSha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},
                            "5190":{"js":null,"pg":"9007199254740993","jsPg":null,"ready":null,"publishedAt":null,"gitSha":null,"solutionGitSha":null},
                            "5100":{"js":null,"pg":"9007199254740993","jsPg":null,"ready":null,"publishedAt":null,"gitSha":null,"solutionGitSha":null}}}
                        """, org.springframework.test.json.JsonCompareMode.STRICT))
                .andReturn();
        assertThat(result.getResponse().getContentAsString()).doesNotContain("fixture_local", "secret", "schema", "bundle");
    }

    @ParameterizedTest
    @CsvSource({"12,7,12,true,true", "12,7,11,true,false", "1,0,0,false,false", "0,0,0,false,false", "12,7,12,false,false"})
    @SuppressWarnings("unchecked")
    void healthReadinessUsesTheSamePublicationGateAsRuntime(String pg, String js, String jsPg, boolean bundlePresent, boolean ready) throws Exception {
        var schema = spy(new EntitySchema()); schema.setId("fixture_b"); schema.setLocalNumber(2);
        doNothing().when(schema).select(any(Connection.class));
        var connection = mock(Connection.class);
        var provenance = mock(PreparedStatement.class);
        var provenanceResult = mock(ResultSet.class);
        when(connection.prepareStatement(anyString())).thenReturn(provenance);
        when(provenance.executeQuery()).thenReturn(provenanceResult);
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.execute(any(ConnectionCallback.class))).thenAnswer(call -> ((ConnectionCallback<?>) call.getArgument(0)).doInConnection(connection));
        var root = new App.RootAppCtxVO(List.of(point(6210, schema, Enums.RequestMode.www)));
        var appCtx = mock(App.AppCtx.class); when(appCtx.root()).thenReturn(root);
        var build = mock(JavaBuildInfo.class); when(build.version()).thenReturn("18");
        try (var versions = org.mockito.Mockito.mockStatic(ConfigurationVersion.class)) {
            versions.when(() -> ConfigurationVersion.read(connection, 6210, false)).thenReturn(new ConfigurationVersion.State(pg, js, jsPg, bundlePresent ? UUID.randomUUID() : null, false));
            var app = new ControllerHealthStatus(build, appCtx, jdbc).status().getBody().apps().get(6210);
            assertThat(app.ready()).isEqualTo(ready);
            assertThat(app.jsPg()).isEqualTo(jsPg);
            assertThat(app.publishedAt()).isNull();
            assertThat(app.gitSha()).isNull();
        }
    }

    private EntityRootEntryPoint point(int id, EntitySchema schema, Enums.RequestMode mode) {
        var point = new EntityRootEntryPoint();
        point.setId(id); point.setSchema(schema); point.setSiteId((byte) 1);
        point.setRequestMode(mode); point.setDeleted(false);
        return point;
    }
}
