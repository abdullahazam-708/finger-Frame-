"use client";

import { EFFECT_CATALOG } from "../lib/effects";

export default function EffectsSidebar({
  activeEffectId,
  adjustments,
  onSelectEffect,
  onAdjustmentChange,
  onResetAdjustments,
}) {
  const activeMeta =
    EFFECT_CATALOG.find((item) => item.id === activeEffectId) || EFFECT_CATALOG[0];
  const supportsSat = activeMeta.supportsSaturation !== false;

  return (
    <aside className="effects-sidebar" aria-label="Visual Effects">
      <div className="sidebar-header">
        <div>
          <h2 className="sidebar-title">Effects</h2>
          <p className="sidebar-subtitle">Select an inside-frame filter</p>
        </div>
        <span className="effect-count">{EFFECT_CATALOG.length} Presets</span>
      </div>

      <div id="effectsGrid" className="effects-grid" role="group" aria-label="Visual effects selection">
        {EFFECT_CATALOG.map((effect) => {
          const isActive = effect.id === activeEffectId;
          return (
            <button
              key={effect.id}
              className={`effect-btn${isActive ? " is-active" : ""}`}
              type="button"
              data-effect={effect.id}
              aria-pressed={isActive}
              onClick={() => onSelectEffect(effect.id)}
            >
              <span className="effect-icon" aria-hidden="true">
                {effect.icon}
              </span>
              <span className="effect-meta">
                <span className="effect-name">{effect.name}</span>
                <span className="effect-desc">{effect.description}</span>
              </span>
              <span className="effect-active-dot" aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <div className="effects-adjustments" aria-label="Effect adjustments">
        <div className="adjustments-header">
          <h3 className="adjustments-title">Adjustments</h3>
          <button
            id="resetAdjustmentsBtn"
            className="btn-text-reset"
            type="button"
            onClick={onResetAdjustments}
          >
            Reset
          </button>
        </div>

        <div className="slider-control">
          <div className="slider-label-row">
            <label htmlFor="intensitySlider">Intensity</label>
            <span id="intensityValue" className="slider-value">
              {adjustments.intensity}%
            </span>
          </div>
          <input
            id="intensitySlider"
            className="range-slider"
            type="range"
            min={0}
            max={100}
            value={adjustments.intensity}
            aria-label="Effect intensity"
            onChange={(e) => onAdjustmentChange("intensity", Number(e.target.value))}
          />
        </div>

        <div className="slider-control">
          <div className="slider-label-row">
            <label htmlFor="brightnessSlider">Brightness</label>
            <span id="brightnessValue" className="slider-value">
              {adjustments.brightness > 0 ? `+${adjustments.brightness}` : adjustments.brightness}
            </span>
          </div>
          <input
            id="brightnessSlider"
            className="range-slider"
            type="range"
            min={-50}
            max={50}
            value={adjustments.brightness}
            aria-label="Brightness"
            onChange={(e) => onAdjustmentChange("brightness", Number(e.target.value))}
          />
        </div>

        <div className="slider-control">
          <div className="slider-label-row">
            <label htmlFor="contrastSlider">Contrast</label>
            <span id="contrastValue" className="slider-value">
              {adjustments.contrast > 0 ? `+${adjustments.contrast}` : adjustments.contrast}
            </span>
          </div>
          <input
            id="contrastSlider"
            className="range-slider"
            type="range"
            min={-50}
            max={50}
            value={adjustments.contrast}
            aria-label="Contrast"
            onChange={(e) => onAdjustmentChange("contrast", Number(e.target.value))}
          />
        </div>

        <div id="saturationControl" className={`slider-control${supportsSat ? "" : " is-disabled"}`}>
          <div className="slider-label-row">
            <label htmlFor="saturationSlider">Saturation</label>
            <span id="saturationValue" className="slider-value">
              {supportsSat ? `${adjustments.saturation}%` : "N/A"}
            </span>
          </div>
          <input
            id="saturationSlider"
            className="range-slider"
            type="range"
            min={0}
            max={200}
            disabled={!supportsSat}
            value={adjustments.saturation}
            aria-label="Saturation"
            onChange={(e) => onAdjustmentChange("saturation", Number(e.target.value))}
          />
        </div>
      </div>
    </aside>
  );
}
