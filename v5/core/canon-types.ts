/** Shared TypeScript contracts for references/canon.json (type-only; 0 runtime bytes). */

export interface PaletteSwatch {
  hex: string;
  name: string;
}

export interface PhysicalMediumText {
  medium_preset?: string;
  support: string;
  pigment_and_binder: string;
  tactile_signature: string;
}

export interface RecordText {
  historical_moment: string;
  artist_thinking: {
    core_philosophy: string;
    primary_voice_or_text: string;
    lived_context_and_habit: string;
  };
  physical_medium: PhysicalMediumText;
  anti_slop_note: string;
  vts_entry_question: string;
  emotional_tensions: string[];
  visual_grammar: {
    light_and_atmosphere: string;
    brushwork_and_edge: string;
    space_and_composition: string;
    color_restraint: string;
  };
}

export interface StudyReference {
  id: string;
  title: string;
  artist: string;
  artist_years: string;
  year: string;
  collection: string;
  rights: {
    status: string;
    object_id: string;
    source_url: string;
    iiif_manifest?: string;
    detail_crop_url?: string;
  };
  palette: PaletteSwatch[];
  region: string;
  emotion_group: string;
  note?: { zh: string; en: string };
}

export interface Artwork extends StudyReference, RecordText {
  tradition: string;
  physical_medium: PhysicalMediumText & { medium_preset: string };
  en: RecordText & { title?: string };
}
