package p.dev;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import p.root.EntityRootEntryPoint;

import java.util.Map;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ControllerDevJsSourceStatusTests {
    private String previousProjectRoot;
    @org.junit.jupiter.api.BeforeEach
    void sourceRoot(@org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        previousProjectRoot = System.getProperty("typeser.project-root");
        System.setProperty("typeser.project-root", p.root.ApplicationRegistryTests.prepareSourceRoot(directory).toString());
    }
    @org.junit.jupiter.api.AfterEach
    void restoreRoot() { System.setProperty("typeser.project-root", previousProjectRoot); }

    @Test
    void localReadAcceptsOnlyRegisteredIdsAndCommitHashes() throws Exception {
        var controller = spy(new ControllerDevJsSourceStatus());
        doReturn(Map.of("apps", Map.of("6240", Map.of("changed", true, "error", "")))).when(controller).compare(anyString(), anyMap());
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        var root = new EntityRootEntryPoint(); root.setId(0);
        var request = get("/api/root/js-source-status").param("environment", "qa").param("publication", "6240:" + "a".repeat(40))
                .requestAttr("entryPoint", root).header("Origin", "http://localhost:15121").with(r -> {
                    r.setLocalPort(5002); r.setServerName("localhost"); r.setRemoteAddr("127.0.0.1"); return r;
                });
        mvc.perform(request).andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:15121"))
                .andExpect(jsonPath("$.apps.6240.changed").value(true));
        verify(controller).compare(eq("qa"), eq(Map.of("6240", "a".repeat(40))));
        for (var selection : new String[]{"6240:--help", "6240:HEAD", "4240:" + "a".repeat(40), "6200:", "6290:"}) {
            mvc.perform(get("/api/root/js-source-status").param("environment", "qa").param("publication", selection)
                    .requestAttr("entryPoint", root).with(r -> {
                        r.setLocalPort(5002); r.setServerName("localhost"); r.setRemoteAddr("127.0.0.1"); return r;
                    })).andExpect(status().isBadRequest());
        }
        verify(controller, times(1)).compare(anyString(), anyMap());
    }
}
