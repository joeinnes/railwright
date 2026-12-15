interface PlanTrainControlsProps {
  speed: number;
  onSpeedChange: (speed: number) => void;
}

export function PlanTrainControls({ speed, onSpeedChange }: PlanTrainControlsProps) {
  const running = speed > 0;
  return (
    <div className="plan-train-controls">
      <button
        type="button"
        aria-label={running ? "Stop train" : "Start train"}
        onClick={() => onSpeedChange(running ? 0 : 1)}
      >
        {running ? "Stop" : "Start"}
      </button>
      <label>
        Speed
        <input
          type="range"
          aria-label="Train speed"
          aria-valuetext={running ? `Speed ${speed} of 5` : "Stopped"}
          min="0"
          max="5"
          step="1"
          value={speed}
          onChange={(event) => onSpeedChange(Number(event.currentTarget.value))}
        />
      </label>
      <output>{speed} / 5</output>
    </div>
  );
}
