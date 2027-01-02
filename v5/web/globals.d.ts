/** Single source of truth for static browser datasets and AtelierV5 runtime globals. */

type AtelierV5Entry = typeof import('./entry.js')
type AtelierCoreArtwork = import('../core/canon-types.js').Artwork
type AtelierReadingNotes = Parameters<AtelierV5Entry['reading']['compose']>[2]
type AtelierStudyPacket =
  Parameters<AtelierV5Entry['chronicle']['study']>[1] &
  AtelierV5Entry['motion']['Packet'] & {
    seed: number
    preset: string
    notes: Record<'zh' | 'en', string[]>
  }

interface AtelierMaterialSurface {
  zh: string[]
  en: string[]
}

interface AtelierMaterialPhysical {
  tooth_pattern: string
  edge_softness_ratio: number
  impasto_height: number
  drying_rate?: number
  seepage_rate?: number
  absorbency: number
  capillary_bleed: number
  pigment_granulation: number
  feibai_threshold: number
  tooth_scale: number
  fiber_anisotropy: number
  bare_ground_target: number
  binder_specular: number
  charcoal_bloom?: number
  edge_roughness?: number
  entry_taper?: number
  exit_taper?: number
  corner_overshoot?: number
  layer_glaze?: number
  svg_turbulence_freq: number
  svg_grain_opacity: number
  label_zh: string
  label_en: string
}

interface AtelierMaterialDataset {
  cues: Record<string, string>
  physical: Record<string, AtelierMaterialPhysical>
  works: Record<string, AtelierMaterialSurface>
  presets: Record<string, AtelierMaterialSurface>
  touches: Record<string, number[][][]>
}

interface AtelierLessonLabel {
  zh: string
  en: string
}

interface AtelierLessonWork {
  id: string
  artist: AtelierLessonLabel
  title: AtelierLessonLabel
  place: AtelierLessonLabel
  year: AtelierLessonLabel
  medium: AtelierLessonLabel
  size_cm: { width: number; height: number; extent: AtelierLessonLabel }
  rights: string
  rights_url: string
  source_url: string
  object_id: string
  work_qid: string
  artist_qid: string
  collection: string
  credit: string
  accessed: string
}

interface AtelierLessonPair {
  title: AtelierLessonLabel
  words: AtelierLessonLabel
  paper: AtelierLessonLabel
  reading: AtelierLessonLabel
  sides: {
    work: string
    gesture: string
    verb: AtelierLessonLabel
    look: AtelierLessonLabel
    try: AtelierLessonLabel
  }[]
}

interface AtelierLessonsDataset {
  works: AtelierLessonWork[]
  pairs: AtelierLessonPair[]
}

interface AtelierCanvasWork extends AtelierCoreArtwork {
  region: 'east_asian' | 'western'
  rights: AtelierCoreArtwork['rights'] & {
    detail_crop_alt?: string
    iiif_attribution?: string
    iiif_license?: string
  }
}

interface Window {
  ATELIER_CANON: AtelierCanvasWork[]
  ATELIER_NOTES: AtelierReadingNotes
  ATELIER_COLLECTION?: string
}

// Static public datasets injected by classic <script> tags.
declare const AtelierMaterialData: AtelierMaterialDataset
declare const AtelierStudies: Record<string, AtelierStudyPacket>
declare const ATELIER_LESSONS: AtelierLessonsDataset

// Checked runtime globals derived directly from v5/web/entry.ts.
declare const AtelierV5: AtelierV5Entry
declare const AtelierBrush: AtelierV5Entry['brush']
declare const AtelierChronicle: AtelierV5Entry['chronicle']
declare const AtelierFoley: AtelierV5Entry['foley']
declare const AtelierGesture: AtelierV5Entry['gesture']
declare const AtelierGestureView: AtelierV5Entry['gestureView']
declare const AtelierJournal: AtelierV5Entry['journal']
declare const AtelierLessonInk: AtelierV5Entry['lessonInk']
declare const AtelierLessons: AtelierV5Entry['lessons']
declare const AtelierMaterials: AtelierV5Entry['materials']
declare const AtelierMeaning: AtelierV5Entry['meaning']
declare const AtelierMedia: AtelierV5Entry['media']
declare const AtelierMotion: AtelierV5Entry['motion']
declare const AtelierPaper: AtelierV5Entry['paper']
declare const AtelierPlate: AtelierV5Entry['plate']
declare const AtelierPrint: AtelierV5Entry['paint']
declare const AtelierReading: AtelierV5Entry['reading']
declare const AtelierReplay: AtelierV5Entry['replay']
declare const AtelierScale: AtelierV5Entry['scale']
declare const AtelierSpacetime: AtelierV5Entry['spacetime']
declare const AtelierSurface: AtelierV5Entry['surface']
declare const AtelierTimeView: AtelierV5Entry['timeView']
declare const AtelierTouch: AtelierV5Entry['touch']
declare const AtelierTrace: AtelierV5Entry['trace']
declare const AtelierVoice: AtelierV5Entry['voice']
declare const AtelierWetGPU: AtelierV5Entry['wetGPU']
declare const AtelierWetfield: AtelierV5Entry['wetfield']
declare const AtelierInk: ReturnType<AtelierV5Entry['ink']>
declare const AtelierRecorder: ReturnType<AtelierV5Entry['recorder']>
declare const AtelierArchive: ReturnType<AtelierV5Entry['archive']>
declare const AtelierNotebook: ReturnType<AtelierV5Entry['notebook']>
