package p.root;

import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.util.MultiValueMap;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import java.util.Map;

@RestController
public class ControllerRuntimeApi {
    private final CServicePgRuntime pgRuntime;
    private final tools.jackson.databind.json.JsonMapper mapper;

    public ControllerRuntimeApi(CServicePgRuntime pgRuntime, tools.jackson.databind.json.JsonMapper mapper) {
        this.pgRuntime = pgRuntime;
        this.mapper = mapper;
    }

    @RequestMapping("/api/runtime/{procedure}")
    Object exchange(@RequestAttribute EntityRootEntryPoint entryPoint,
                @PathVariable String procedure,
                @RequestAttribute boolean productionRuntime,
                @RequestAttribute String browserCookieHash,
                @RequestAttribute String browserOrigin,
                @RequestHeader(value = "X-PG-Version", required = false) String pgVersion,
                @RequestHeader(value = "X-Deploy-Version", required = false) String deployVersion,
                HttpServletRequest servletRequest, HttpServletResponse servletResponse) throws Exception {
        if (!"POST".equals(servletRequest.getMethod())) return org.springframework.http.ResponseEntity.status(405).header("Allow", "POST").build();
        var input = new org.springframework.http.server.ServletServerHttpRequest(servletRequest);
        var converter = new org.springframework.http.converter.json.JacksonJsonHttpMessageConverter(mapper);
        if (input.getHeaders().getContentType() == null || !converter.canRead(Map.class, input.getHeaders().getContentType())) {
            return org.springframework.http.ResponseEntity.status(415).build();
        }
        @SuppressWarnings("unchecked") var body = (Map<String,Object>) converter.read(Map.class, input);
        if (body == null) throw new org.springframework.http.converter.HttpMessageNotReadableException("Request body is required",input);
        return call(entryPoint, body, procedure, productionRuntime, browserCookieHash,
                browserOrigin, pgVersion, deployVersion, servletRequest, servletResponse);
    }

    Object call(EntityRootEntryPoint entryPoint, Map<String,Object> body, String procedure, boolean productionRuntime,
                String browserCookieHash, String browserOrigin, String pgVersion, String deployVersion,
                HttpServletRequest servletRequest, HttpServletResponse servletResponse) {
        var request = new PgRequest(procedure, body, productionRuntime, pgVersion, deployVersion,
                false, "", browserCookieHash, browserOrigin, "", servletRequest.getParameter("by_user"),
                BrowserRequestIp.address(servletRequest));
        var timings = new java.util.LinkedHashMap<String, Double>();
        try {
            return pgRuntime.callForBrowser(request, entryPoint, timings);
        } finally {
            servletResponse.setHeader("Server-Timing", timings.entrySet().stream()
                    .map(phase -> phase.getKey() + ";dur=" + String.format(java.util.Locale.ROOT, "%.3f", phase.getValue()))
                    .collect(java.util.stream.Collectors.joining(", ")));
        }
    }

    @PostMapping(value = "/api/runtime/save_obj_with_blobs", consumes = "multipart/form-data")
    Object saveWithBlobs(@RequestAttribute EntityRootEntryPoint entryPoint,
                        @RequestParam String request, @RequestParam String blobs,
                        @RequestParam MultiValueMap<String, MultipartFile> files,
                        @RequestAttribute boolean productionRuntime,
                        @RequestAttribute String browserCookieHash,
                        @RequestAttribute String browserOrigin,
                        @RequestHeader(value = "X-PG-Version", required = false) String pgVersion,
                        @RequestHeader(value = "X-Deploy-Version", required = false) String deployVersion,
                        HttpServletRequest servletRequest) {
        return pgRuntime.saveWithBlobs(entryPoint, browserCookieHash, browserOrigin, request, blobs, files,
                productionRuntime, pgVersion, deployVersion, servletRequest.getParameter("by_user"));
    }

    @RequestMapping(value = "/api/blob/{owner}/{field}/{version}", method = {RequestMethod.GET, RequestMethod.HEAD})
    void readBlob(@RequestAttribute EntityRootEntryPoint entryPoint, @PathVariable String owner,
                  @PathVariable int field, @PathVariable int version,
                  @RequestAttribute String browserCookieHash,
                  @RequestAttribute String browserOrigin,
                  HttpServletRequest request, HttpServletResponse response) {
        pgRuntime.readBlob(entryPoint, browserCookieHash, browserOrigin, request.getParameter("by_user"),
                owner, field, version, request, response);
    }
}
