import {privacyActions, privacyContent, privacyPage} from "./auth.module.css";

export function PrivacyPolicy() {
    return <main className={privacyPage}><article className={privacyContent}>
        <h1>Sign-in privacy</h1>
        <p>This portal signs you in to the TypeSer application that sent you here. The application uses your provider’s account identifier and verified email to match your account and apply its access rules.</p>
        <h2>Cookies and sessions</h2>
        <p>During sign-in, short-lived cookies connect the provider’s response to your request. The application uses a session cookie for subsequent requests. Signing out revokes that session.</p>
        <h2>Your account</h2>
        <p>For questions about access, retention or removal of your account data, contact the operator of the application where you signed in.</p>
        <div className={privacyActions}><a href="/">Return to sign in</a></div>
    </article></main>;
}
