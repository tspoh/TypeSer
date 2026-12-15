package p.root;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

// node src/test/postgres/run-demo-postgres-suite.mjs --jdbc
@EnabledIfEnvironmentVariable(named = "TYPESER_DISPOSABLE_PG", matches = "1")
class RefusedMultipartTests {
    @Test
    void rollsBackAttachmentAndBytesAfterOnWrite() throws Exception {
        int port = Integer.parseInt(System.getenv("PGPORT"));
        var source = new DriverManagerDataSource("jdbc:postgresql://127.0.0.1:" + port +
                "/typeser_post208_verification?currentSchema=demo_typeser&options=-c%20typeser.environment=dev",
                "postgres", System.getenv("PGPASSWORD"));
        var jdbc = new JdbcTemplate(source);
        var journal = mock(EventJournal.class);
        var schema = new EntitySchema();
        schema.setId("demo_typeser");
        schema.setLocalNumber(1);
        var entry = new EntityRootEntryPoint();
        entry.setSchema(schema);
        entry.setId(15350);
        entry.setSiteId((byte) 2);
        entry.setRequestMode(Enums.RequestMode.www);
        var request = jdbc.queryForObject("""
                SELECT jsonb_build_object('1','00000000-0000-0000-0000-00000000'||right(id,4),
                    '2',jsonb_build_object((SELECT field_id FROM a_type_field_map WHERE owner_id=tm.id AND field_name='description$'),
                        'Refused attachment','6','refusal.txt',
                        '-8',(SELECT ref$ FROM demo_sku WHERE NOT is_group$ LIMIT 1)),
                    '3','[]'::jsonb,'4',gen_random_uuid())::text
                FROM a_type_map tm WHERE type_name='demo_attachment' AND t_typ='t'
                """, String.class);
        var mime = jdbc.queryForObject("SELECT ref$ FROM sys_mime_type LIMIT 1", String.class);
        var files = new LinkedMultiValueMap<String, MultipartFile>();
        files.add("1", new MockMultipartFile("1", "refusal bytes".getBytes(StandardCharsets.UTF_8)));
        try (var connection = source.getConnection()) {
            var writer = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
            var service = new CServicePgRuntime(writer, new ObjectMapper(), new BrowserSessionService(writer, journal),
                    new BlobImageProcessor(), null, journal);
            for (int attempt = 0; attempt < 2; attempt++) {
                var response = service.saveWithBlobs(entry, "b".repeat(64), "http://localhost:15351", request,
                        "[{\"field_id\":1,\"mime\":\"" + mime + "\",\"clear\":false}]", files, false, null, null, "");
                assertThat(response.get("ok")).as("%s", response).isEqualTo(0);
                assertThat(response.get("msg").toString()).contains("Write refused by OnWrite");
                assertThat(response.containsKey("1")).isFalse();
                assertThat(connection.getAutoCommit()).isTrue();
                assertThat(writer.queryForObject("SELECT 1", Integer.class)).isEqualTo(1);
            }
        }
        // DriverManagerDataSource opens a new physical connection for each operation.
        assertThat(jdbc.queryForObject("""
                SELECT NOT EXISTS (SELECT FROM demo_attachment WHERE file_name$='refusal.txt')
                   AND NOT EXISTS (SELECT FROM a_blob WHERE data='refusal bytes'::bytea)
                   AND NOT EXISTS (TABLE refusal_events)
                """, Boolean.class)).isTrue();
    }
}
