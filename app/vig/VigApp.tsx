import "./vig.css";

export default function VigApp() {
  return (
    <div className="vig-root">
      <header className="vig-header">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="vig-header-logo" src="/vig/VIG.svg" alt="VIG" />
      </header>
      <main className="vig-main">
        <p className="vig-development-notice">
          VIG is still in development, but will soon be home to a platform designed to facilitate bets.
        </p>
      </main>
    </div>
  );
}
