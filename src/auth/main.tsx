import {initPathname, rootReact} from "src/platform/auth/pre-helpers";
import {launchAuth$} from "src/platform/auth/auth-launch";
import {AuthForm} from "src/auth/AuthForm";
import {PrivacyPolicy} from "./PrivacyPolicy";

if (initPathname === "/privacy") rootReact.render(<PrivacyPolicy/>);
else await launchAuth$(AuthForm);
