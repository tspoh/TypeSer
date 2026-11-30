package p.root;

import java.util.Map;

public interface DevAuthResolver {
    record Resolution(String bootstrap, boolean existingCookie, Map<?, ?> refusal) {
        public Resolution(String bootstrap, boolean existingCookie) {
            this(bootstrap, existingCookie, null);
        }
    }

    Resolution resolve(EntityRootEntryPoint entryPoint, String requestedUser,
                       String browserCookieHash, String browserOrigin);
}
