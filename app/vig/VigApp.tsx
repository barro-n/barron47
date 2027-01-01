import "./vig.css";

export default function VigApp() {
  return (
    <div className="vig-root">
      <header className="vig-header">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="vig-header-logo" src="/vig/VIG.svg" alt="VIG" />
      </header>
    </div>
  );
}
