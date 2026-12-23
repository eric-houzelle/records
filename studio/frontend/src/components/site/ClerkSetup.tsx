/** Shown instead of the site while the Clerk keys are missing. */
export function ClerkSetup() {
  return (
    <div className="auth-page">
      <div className="setup">
        <div className="eyebrow">Configuration</div>
        <h1>Il manque les clés Clerk.</h1>
        <p>Les comptes (connexion Google, e-mail) sont gérés par Clerk. Pour les activer :</p>
        <ol>
          <li>Crée un compte sur <a href="https://dashboard.clerk.com/sign-up" target="_blank" rel="noreferrer">dashboard.clerk.com</a>,
            puis une application. Coche <b>Google</b> et <b>E-mail</b> comme moyens de connexion.</li>
          <li>Dans <b>Configure → API keys</b>, copie les deux clés.</li>
          <li>Crée le fichier <code>studio/frontend/.env.local</code> avec ces deux lignes :
            <pre>{"NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_…\nCLERK_SECRET_KEY=sk_test_…"}</pre></li>
          <li>Relance le studio : <code>./run.sh</code></li>
        </ol>
        <p className="fine">La clé secrète ne quitte pas ta machine : seul le front Next.js s&apos;en sert, pour parler à Clerk.</p>
      </div>
    </div>
  );
}
