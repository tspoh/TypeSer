// Only the protected publication entry can load the versioned application bundle.
import {configurationVersionQuery$} from "./configuration-version";
import {configurationLoadFailed$, initResponse$} from "./pre-auth";

export * from "./pre-auth";

if (initResponse$.ok && import.meta.env.TYPESER_PROTECTED_MAIN) {
    for (const link of document.getElementsByTagName("link"))
        if (link.rel === "typeser-stylesheet") link.rel = "stylesheet";
    const mainUrl$ = "/-main.mjs?uid=" + initResponse$.jsUid + "&" + configurationVersionQuery$(initResponse$.configuration_version);
    void import(/* @vite-ignore */ mainUrl$).catch(configurationLoadFailed$);
}
