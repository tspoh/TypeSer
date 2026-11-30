package p.root;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class HttpOriginTests {
    @Test
    void normalizesCaseSlashAndDefaultPorts() {
        assertThat(HttpOrigin.normalize("HTTPS://FIXTURE.EXAMPLE.TEST/")).isEqualTo("https://fixture.example.test");
        assertThat(HttpOrigin.normalize("http://LOCALHOST:80")).isEqualTo("http://localhost");
        assertThat(HttpOrigin.normalize("https://example.com:8443")).isEqualTo("https://example.com:8443");
    }

    @Test
    void rejectsAnythingBeyondAnHttpOrigin() {
        for (var value : new String[]{"fixture.example.test", "ftp://fixture.example.test", "https://u@fixture.example.test",
                "https://fixture.example.test/a", "https://fixture.example.test?q=1", "https://fixture.example.test#x"}) {
            assertThatThrownBy(() -> HttpOrigin.normalize(value)).isInstanceOf(IllegalArgumentException.class);
        }
    }
}
