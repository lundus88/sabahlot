"use client";

import { useId, useState } from "react";
import type { AppLanguage } from "@/lib/i18n/appLanguageStorage";
import {
  getSmartNextRecommendations,
  type SmartNextActionId,
  type SmartNextContext,
  type SmartNextReasonCode,
} from "@/lib/smart-next";

const COPY = {
  en: {
    title: "What should you do next?",
    expand: "Show suggested actions",
    collapse: "Hide suggested actions",
    empty: "Add some land information and SabahLot will suggest the next useful step.",
    actions: {
      upload_document: "Upload a Land Document",
      mark_land: "Mark My Land",
      prepare_application: "Prepare Land Application",
      professional_help: "Get Professional Help",
      review_land_summary: "Review My Land",
    } as Record<SmartNextActionId, string>,
    reasons: {
      document_context_missing: "A document can help clarify the land matter.",
      location_context_missing: "Marking the land gives the next step better context.",
      application_preparation: "Your current information points to an application-preparation step.",
      professional_attention: "This matter may benefit from professional review.",
      context_ready: "You already have enough context to continue.",
    } as Record<SmartNextReasonCode, string>,
  },
  ms: {
    title: "Apa tindakan seterusnya?",
    expand: "Papar cadangan tindakan",
    collapse: "Sembunyikan cadangan tindakan",
    empty: "Tambah maklumat tanah dan SabahLot akan cadangkan langkah berguna seterusnya.",
    actions: {
      upload_document: "Muat Naik Dokumen Tanah",
      mark_land: "Tandakan Tanah Saya",
      prepare_application: "Sediakan Permohonan Tanah",
      professional_help: "Dapatkan Bantuan Profesional",
      review_land_summary: "Semak Tanah Saya",
    } as Record<SmartNextActionId, string>,
    reasons: {
      document_context_missing: "Dokumen boleh membantu menjelaskan urusan tanah ini.",
      location_context_missing: "Menandakan tanah memberi konteks yang lebih baik untuk langkah seterusnya.",
      application_preparation: "Maklumat semasa menunjukkan langkah persediaan permohonan.",
      professional_attention: "Urusan ini mungkin memerlukan semakan profesional.",
      context_ready: "Konteks anda sudah mencukupi untuk meneruskan.",
    } as Record<SmartNextReasonCode, string>,
  },
} as const;

export interface SmartNextPanelProps {
  language: AppLanguage;
  context: SmartNextContext;
  onAction: (action: SmartNextActionId) => void;
}

export default function SmartNextPanel({
  language,
  context,
  onAction,
}: SmartNextPanelProps) {
  const copy = language === "ms" ? COPY.ms : COPY.en;
  const recommendations = getSmartNextRecommendations(context);
  const [collapsed, setCollapsed] = useState(false);
  const panelId = useId();

  return (
    <section className={`sl-smart-next${collapsed ? " is-collapsed" : ""}`} aria-label={copy.title}>
      <div className="sl-smart-next-heading">
        <h2>{copy.title}</h2>
        <button
          type="button"
          className="sl-smart-next-toggle"
          aria-expanded={!collapsed}
          aria-controls={panelId}
          aria-label={collapsed ? copy.expand : copy.collapse}
          onClick={() => setCollapsed((value) => !value)}
        >
          <span aria-hidden="true" />
        </button>
      </div>

      <div id={panelId} hidden={collapsed}>
        {recommendations.length === 0 ? (
          <p className="sl-smart-next-empty">{copy.empty}</p>
        ) : (
          <div className="sl-smart-next-list">
            {recommendations.map((recommendation, index) => (
              <button
                key={recommendation.action}
                type="button"
                className={`sl-smart-next-item ${index === 0 ? "is-primary" : ""}`}
                onClick={() => {
                  setCollapsed(true);
                  onAction(recommendation.action);
                }}
              >
                <span className="sl-smart-next-copy">
                  <strong>{copy.actions[recommendation.action]}</strong>
                  <small>{copy.reasons[recommendation.reason]}</small>
                </span>
                <span className="sl-smart-next-arrow" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
