package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import p.AppCtxSelectionTests.Fixture;
import tools.jackson.databind.ObjectMapper;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.sql.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual central AppCtx image; all transports, JDBC and transactions below are doubles. */
class SelectedContextConsumersTests {
    @TempDir Path temporary;

    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void connectorCustomizerAndRoutingConsumeOnlyTheActualSelectedImage(String choice) throws Exception {
        var f=new Fixture(temporary,choice);f.initialize();var filter=new ConfigRoot();filter.appCtx=f.app;
        filter.authSecret="";filter.serverPort=15002;filter.environment=f.environment;
        // Factory/connector construction is inert: no getWebServer, start, bind or listener call.
        var factory=spy(new org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory());
        filter.tomcatCustomizer().customize(factory);
        var connectors=org.mockito.ArgumentCaptor.forClass(org.apache.catalina.connector.Connector.class);
        verify(factory,times(f.selected().binding().ports().javaPorts().size())).addAdditionalConnectors(connectors.capture());
        assertThat(connectors.getAllValues()).extracting(org.apache.catalina.connector.Connector::getPort).containsExactlyInAnyOrderElementsOf(f.selected().binding().ports().javaPorts());
        for(var connector:connectors.getAllValues())assertThat(((org.apache.coyote.AbstractProtocol<?>)connector.getProtocolHandler()).getAddress().getHostAddress()).isEqualTo("127.0.0.1");
        for(var row:f.entries)for(var port:row.javaPorts()) {
            var actual=EntryPointRouting.resolve(f.app.root().entryPoints(),false,port,null,15002);
            if(f.configurations.contains(row.getSchema().getId()))assertThat(actual.getId()).isEqualTo(row.getId());else assertThat(actual).isNull();
        }
        if(!choice.equals("both")) {
            var request=new MockHttpServletRequest("GET","/");request.setLocalPort(choice.equals("empty_template")?15321:15221);
            var response=new MockHttpServletResponse();var chain=mock(jakarta.servlet.FilterChain.class);
            filter.doFilter(request,response,chain);assertThat(response.getStatus()).isEqualTo(401);assertThat(response.getContentAsString()).isEqualTo("401/2");verifyNoInteractions(chain);
        }
    }

    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    void authenticationOriginAndSiteTopologyUseTheActualCentralContext(String choice) throws Exception {
        var f=new Fixture(temporary,choice);f.initialize();var controller=new ControllerAuth();controller.appCtx=f.app;
        controller.browserSessions=mock(BrowserSessionService.class);controller.pgRuntime=mock(CServicePgRuntime.class);controller.pgDba=mock(CServicePgDba.class);controller.devAuthResolver=mock(ObjectProvider.class);
        when(controller.pgRuntime.call(any(),any())).thenReturn(Map.of("ok",1));when(controller.browserSessions.cookieHash(any(),any(),anyBoolean(),anyString())).thenReturn("");
        for(var schema:f.configurations) {
            var current=f.app.root().entryPoints().stream().filter(point->point.getSchema()!=null&&point.getSchema().getId().equals(schema)&&point.getRequestMode()==Enums.RequestMode.corp).findFirst().orElseThrow();
            var origin="http://localhost:"+(current.getId()+1);var encoded=Base64.getEncoder().encodeToString(origin.getBytes(StandardCharsets.UTF_8));
            var portal=f.app.root().entryPoints().stream().filter(p->p.getRequestMode()==Enums.RequestMode.auth && p.getSchema().getId().equals(schema)).findFirst().orElseThrow();
            assertThat(controller.getEntryPointByOrigin(encoded, portal, false).getId()).isEqualTo(current.getId());
            var request=new MockHttpServletRequest();request.setLocalPort(current.getId()+1);request.setAttribute("isServerSecure",false);
            when(controller.browserSessions.requireTrustedOrigin(request,current)).thenReturn(origin);
            var result=(Map<?,?>)controller.applicationInit(current,true,false,Map.of("application_sites",List.of("untrusted")),request,new MockHttpServletResponse());
            var sites=(List<EntryPointRouting.ApplicationSite>)result.get("application_sites");
            var expected=f.app.root().entryPoints().stream().filter(point->point.getSchema()!=null&&point.getSchema().getId().equals(schema)&&(point.getRequestMode()==Enums.RequestMode.corp||point.getRequestMode()==Enums.RequestMode.www)).toList();
            assertThat(sites).hasSize(expected.size());assertThat(sites).allMatch(site->site.url().startsWith("http://localhost:"+(schema.equals("empty_template")?"152":"153")));
        }
        if(!choice.equals("both")) {
            var origin="http://localhost:"+(choice.equals("empty_template")?15321:15221);
            var portal=f.app.root().entryPoints().stream().filter(p->p.getRequestMode()==Enums.RequestMode.auth).findFirst().orElseThrow();
            assertThat(controller.getEntryPointByOrigin(Base64.getEncoder().encodeToString(origin.getBytes(StandardCharsets.UTF_8)), portal, false)).isNull();
        }
        verifyNoInteractions(controller.pgDba);
    }

    @ParameterizedTest @ValueSource(strings={"empty_template","demo_typeser","both"})
    @SuppressWarnings("unchecked")
    void healthReadsVersionsOnlyForSelectedEntriesThroughMockJdbc(String choice) throws Exception {
        var f=new Fixture(temporary,choice);f.initialize();var jdbc=mock(JdbcTemplate.class);var connection=mock(Connection.class);var selectedSchemas=new ArrayList<String>();
        when(connection.prepareStatement(anyString())).thenAnswer(call->{var sql=call.getArgument(0,String.class);var statement=mock(PreparedStatement.class);var result=mock(ResultSet.class);when(result.next()).thenReturn(true);when(statement.executeQuery()).thenReturn(result);
            if(sql.contains("pg_namespace"))doAnswer(value->{selectedSchemas.add(value.getArgument(1));return null;}).when(statement).setString(eq(1),anyString());return statement;});
        when(jdbc.execute(any(ConnectionCallback.class))).thenAnswer(call->((ConnectionCallback<?>)call.getArgument(0)).doInConnection(connection));
        var build=mock(JavaBuildInfo.class);when(build.version()).thenReturn("synthetic-build");
        try(var versions=mockStatic(ConfigurationVersion.class)) {
            versions.when(()->ConfigurationVersion.read(eq(connection),anyInt(),eq(false))).thenReturn(new ConfigurationVersion.State("0","0","0",null,false));
            var result=new ControllerHealthStatus(build,f.app,jdbc).status().getBody();assertThat(result.java()).isEqualTo("synthetic-build");
            assertThat(result.apps().keySet()).containsExactlyInAnyOrderElementsOf(f.app.root().entryPoints().stream().filter(point->point.getId()!=0).map(EntityRootEntryPoint::getId).toList());
            assertThat(new HashSet<>(selectedSchemas)).containsExactlyInAnyOrderElementsOf(f.configurations);
            versions.verify(()->ConfigurationVersion.read(eq(connection),anyInt(),eq(false)),times(result.apps().size()));
        }
    }

    private byte[] authBundle(ObjectMapper mapper) throws Exception {
        var file="independent fixture".getBytes(StandardCharsets.UTF_8);var digest=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(file));
        var manifest=mapper.writeValueAsBytes(new ControllerDeploy.BundleManifest(3,"0","1".repeat(40),List.of(new ControllerDeploy.BundleFile("/index.html",false,file.length,digest))));
        var bytes=new ByteArrayOutputStream();try(var output=new DataOutputStream(bytes)){output.write(new byte[]{'R','1','B','1'});output.writeInt(manifest.length);output.write(manifest);output.write(file);}return bytes.toByteArray();
    }
    private ControllerDeploy deploy(Fixture f,int id) {
        var controller=new ControllerDeploy();controller.appCtx=f.app;controller.deploySecret="synthetic-deploy-token";controller.entryPointRepository=mock(EntityRootEntryPointRepo.class);controller.jdbcTemplate=mock(JdbcTemplate.class);controller.objectMapper=new ObjectMapper();
        when(controller.entryPointRepository.findById(id)).thenReturn(Optional.of(f.row(id)));
        when(controller.jdbcTemplate.queryForObject(anyString(),eq(String.class))).thenReturn("typeser_dev");
        // Connection callbacks are deliberately not executed; this tests controller/context decisions, not DB effects.
        return controller;
    }
    @ParameterizedTest @ValueSource(ints={15210,15310})
    void independentDeployByIdAndActualAfterCommitKeepBindingWithoutActivatingUnselected(int id) throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var original=f.selected();var controller=deploy(f,id);var uid=UUID.randomUUID();
        assertThat(((Map<?,?>)controller.deploymentState(f.row(0),id,"synthetic-deploy-token")).get("database")).isEqualTo("typeser_dev");
        var request=new MockHttpServletRequest();request.setContent(authBundle(controller.objectMapper));
        TransactionSynchronizationManager.initSynchronization();
        try {
            assertThat(controller.deployJS(request,f.row(0),id,"synthetic-deploy-token",uid)).isEqualTo("Ok");
            assertThat(f.row(id).getSecret()).isEqualTo(uid);assertThat(f.selected()).isSameAs(original);
            var callbacks=TransactionSynchronizationManager.getSynchronizations();assertThat(callbacks).hasSize(1);callbacks.getFirst().afterCommit();
        } finally {TransactionSynchronizationManager.clearSynchronization();}
        assertThat(f.selected().binding()).isSameAs(original.binding());assertThat(f.app.root().entryPoints()).extracting(EntityRootEntryPoint::getId).containsExactly(0,15200,15210,15220);
        if(id==15210)assertThat(f.app.root().entryPoints().stream().filter(point->point.getId()==id).findFirst().orElseThrow().getSecret()).isEqualTo(uid);
        verify(controller.entryPointRepository).saveAndFlush(same(f.row(id)));verify(f.source,times(2)).read(same(f.scope));
    }

    @Test void simulatedAfterCommitRefusalDoesNotReplayBundleOrPretendRollback() throws Exception {
        var f=new Fixture(temporary,"empty_template");f.initialize();var binding=f.selected().binding();var controller=deploy(f,15310);var uid=UUID.randomUUID();
        var request=new MockHttpServletRequest();request.setContent(authBundle(controller.objectMapper));
        TransactionSynchronizationManager.initSynchronization();
        try {
            controller.deployJS(request,f.row(0),15310,"synthetic-deploy-token",uid);f.namespaces.remove("empty_template");
            assertThatThrownBy(()->TransactionSynchronizationManager.getSynchronizations().getFirst().afterCommit()).hasMessage("context_namespace_missing");
        } finally {TransactionSynchronizationManager.clearSynchronization();}
        assertThat(f.row(15310).getSecret()).isEqualTo(uid);assertThatThrownBy(f.app::root).hasMessage("context_namespace_missing");assertThat(f.selected().binding()).isSameAs(binding);
        verify(controller.entryPointRepository).saveAndFlush(same(f.row(15310)));verify(controller.entryPointRepository).findById(15310);verifyNoMoreInteractions(controller.entryPointRepository);
    }
}
