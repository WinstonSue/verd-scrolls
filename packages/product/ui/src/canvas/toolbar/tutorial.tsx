import React from 'react';
import { useI18n } from '../../i18n';
import './tutorial.scss';

export const Tutorial: React.FC<{ onSkip?: () => void }> = ({ onSkip }) => {
  const { t } = useI18n();

  return (
    <div className="verd-board-tutorial">
      <div className="tutorial-overlay">
        <div className="tutorial-content">
          <h1 className="brand-title">{t('app.name')}</h1>
          <p className="brand-description">{t('tutorial.description')}</p>
          <p className="brand-tooltip">{t('tutorial.dataDescription')}</p>
          <p className="brand-tooltip">{t('tutorial.markdown')}</p>
          {onSkip && (
            <button
              type="button"
              className="tutorial-skip"
              onClick={onSkip}
              aria-label={t('tutorial.skip')}
            >
              {t('tutorial.skip')}
            </button>
          )}

          <div className="feature-pointer top-left">
            <svg
              className="pointer-arrow-svg"
              width="120"
              height="80"
              viewBox="0 0 120 80"
            >
              <defs>
                <marker
                  id="arrow-left"
                  markerWidth="10"
                  markerHeight="10"
                  refX="0"
                  refY="3"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <path
                    d="M0,0 L0,6 L6,3 z"
                    fill="var(--vm-foreground-tertiary)"
                  />
                </marker>
              </defs>
              <path
                d="M 105,56 Q 55,54 14,32"
                fill="none"
                stroke="var(--vm-foreground-tertiary)"
                strokeWidth="1.5"
                markerEnd="url(#arrow-left)"
              />
            </svg>
            <div className="pointer-content">
              <p>{t('tutorial.creationToolbar')}</p>
            </div>
          </div>

          <div className="feature-pointer top-right">
            <svg
              className="pointer-arrow-svg"
              width="120"
              height="90"
              viewBox="0 0 120 90"
            >
              <defs>
                <marker
                  id="arrow-top"
                  markerWidth="10"
                  markerHeight="10"
                  refX="0"
                  refY="3"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <path
                    d="M0,0 L0,6 L6,3 z"
                    fill="var(--vm-foreground-tertiary)"
                  />
                </marker>
              </defs>
              <path
                d="M 35,76 Q 75,60 96,14"
                fill="none"
                stroke="var(--vm-foreground-tertiary)"
                strokeWidth="1.5"
                markerEnd="url(#arrow-top)"
              />
            </svg>
            <div className="pointer-content">
              <p>{t('tutorial.appToolbar')}</p>
            </div>
          </div>

          <div className="feature-pointer bottom-right">
            <svg
              className="pointer-arrow-svg"
              width="160"
              height="90"
              viewBox="0 0 160 90"
            >
              <defs>
                <marker
                  id="arrow-right"
                  markerWidth="10"
                  markerHeight="10"
                  refX="0"
                  refY="3"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <path
                    d="M0,0 L0,6 L6,3 z"
                    fill="var(--vm-foreground-tertiary)"
                  />
                </marker>
              </defs>
              <path
                d="M 20,24 Q 75,20 112,68"
                fill="none"
                stroke="var(--vm-foreground-tertiary)"
                strokeWidth="1.5"
                markerEnd="url(#arrow-right)"
              />
            </svg>
            <div className="pointer-content">
              <p>{t('tutorial.themeDescription')}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
