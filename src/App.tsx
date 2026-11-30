import ThreadList from "./components/ThreadList";

// Minimal monitoring/HITL dashboard: see incoming threads, their
// classification, routing decision, and reply — same review pattern
// as rootcause-ai's HITL screen. Expand as needed.
export default function App() {
  return (
    <div style={{ fontFamily: "sans-serif", padding: 24, maxWidth: 900, margin: "0 auto" }}>
      <h1>doubtmail-ai · thread monitor</h1>
      <ThreadList />
    </div>
  );
}
