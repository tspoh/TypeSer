package p.root;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Objects;

/** An unconfigured deployment secret disables every protected operation. */
public final class DeployToken {
    private DeployToken() {}

    public static void require(String query, String header, String expected) {
        if (expected == null || expected.isBlank() ||
                query != null && header != null && !Objects.equals(query, header) ||
                !Objects.equals(header != null ? header : query, expected)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
    }
}
