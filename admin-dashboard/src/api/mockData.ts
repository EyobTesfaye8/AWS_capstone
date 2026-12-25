import type {
  DocumentMetadata,
  PipelineStageKey,
  PipelineStageState,
  RagRetrievedImage,
  VectorChunkRecord,
} from '../types/rag';

/**
 * Sample SVG data URL generator for mock extracted figures (purely for local UI testing).
 * In production, images are stored on the backend in crop-specific directories and served via URL.
 */
function makeDiagramPlaceholder(title: string, subtitle: string, accent: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">
    <rect width="480" height="300" rx="12" fill="#f8fafc"/>
    <rect x="16" y="16" width="448" height="268" rx="8" fill="#ffffff" stroke="${accent}" stroke-opacity="0.35" stroke-width="2" stroke-dasharray="6 4"/>
    <circle cx="240" cy="112" r="34" fill="${accent}" fill-opacity="0.14"/>
    <path d="M225 122 C228 96, 250 92, 258 92 C258 112, 246 128, 225 122 Z" fill="${accent}"/>
    <path d="M223 125 L242 106" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/>
    <text x="240" y="182" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="16" font-weight="600" fill="#0f172a">${title}</text>
    <text x="240" y="206" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="12" fill="#475569">${subtitle}</text>
    <text x="240" y="242" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11" fill="#94a3b8">Mock Extracted PDF Figure Preview</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Initial mock documents aligned with the 7 real PDF files currently present in `rag/data/`.
 * File sizes reflect actual sizes observed on disk during repository inspection.
 */
export const INITIAL_MOCK_DOCUMENTS: DocumentMetadata[] = [
  {
    id: 'doc-tomato-001',
    title: 'Tomato Production & Integrated Disease Guide',
    filename: 'Tomato.pdf',
    crop: 'tomato',
    document_type: 'crop_production',
    author: 'FAO Plant Production Division',
    publication_year: 2023,
    source_organization: 'Food and Agriculture Organization (FAO)',
    source_url: 'https://www.fao.org/publications/en/',
    keywords: ['tomato', 'late blight', 'early blight', 'fungicide', 'IPM'],
    description:
      'Comprehensive field guide covering tomato cultivation, late blight (Phytophthora infestans), early blight, bacterial wilt, and integrated crop protection.',
    storage_path: 'knowledge_base/tomato/production/Tomato.pdf',
    file_size_bytes: 2238381,
    page_count: 64,
    upload_date: '2026-12-10T09:15:00Z',
    updated_at: '2026-12-10T09:18:40Z',
    status: 'INDEXED',
    chunk_count: 142,
    image_count: 28,
    embedding_count: 170,
    processing_time_ms: 48200,
  },
  {
    id: 'doc-tomato-002',
    title: 'Vegetable Diseases — Integrated Disease Management (IDM)',
    filename: 'Vegetable-diseases-IDM-A-5.pdf',
    crop: 'tomato',
    document_type: 'disease_management',
    author: 'Dr. R. K. Verma & Extension Team',
    publication_year: 2022,
    source_organization: 'Agricultural Extension Research Center',
    keywords: ['late blight', 'leaf spot', 'IDM', 'vegetable diseases', 'prevention'],
    description:
      'Diagnostic symptoms, life cycle diagrams, cultural prevention, and fungicide rotation schedules for major solanaceous vegetable diseases.',
    storage_path: 'knowledge_base/tomato/disease/Vegetable-diseases-IDM-A-5.pdf',
    file_size_bytes: 1000294,
    page_count: 38,
    upload_date: '2026-12-12T14:22:00Z',
    updated_at: '2026-12-12T14:24:10Z',
    status: 'INDEXED',
    chunk_count: 89,
    image_count: 19,
    embedding_count: 108,
    processing_time_ms: 31400,
  },
  {
    id: 'doc-maize-001',
    title: 'Maize Agronomy, Pests & Disease Handbook',
    filename: 'maiz.pdf',
    crop: 'maize',
    document_type: 'extension_manual',
    author: 'CIMMYT Maize Program',
    publication_year: 2024,
    source_organization: 'International Maize and Wheat Improvement Center',
    source_url: 'https://www.cimmyt.org/',
    keywords: ['maize', 'fall armyworm', 'northern corn leaf blight', 'rust', 'spacing'],
    description:
      'Field manual detailing maize foliar diseases, fall armyworm scouting thresholds, nutrient deficiencies, and post-harvest management.',
    storage_path: 'knowledge_base/maize/extension/maiz.pdf',
    file_size_bytes: 6943000,
    page_count: 112,
    upload_date: '2026-12-14T11:05:00Z',
    updated_at: '2026-12-14T11:09:20Z',
    status: 'INDEXED',
    chunk_count: 268,
    image_count: 46,
    embedding_count: 314,
    processing_time_ms: 79500,
  },
  {
    id: 'doc-potato-001',
    title: 'Potato Late Blight & Tuber Health Management',
    filename: 'potato.pdf',
    crop: 'potato',
    document_type: 'disease_management',
    author: 'CIP Crop Health Group',
    publication_year: 2023,
    source_organization: 'International Potato Center (CIP)',
    source_url: 'https://cipotato.org/',
    keywords: ['potato', 'late blight', 'early blight', 'tuber rot', 'seed certification'],
    description:
      'Research-backed strategies for managing late blight, blackleg, and viral degeneration in smallholder potato systems.',
    storage_path: 'knowledge_base/potato/disease/potato.pdf',
    file_size_bytes: 1669021,
    page_count: 49,
    upload_date: '2026-12-16T08:40:00Z',
    updated_at: '2026-12-16T08:42:55Z',
    status: 'INDEXED',
    chunk_count: 118,
    image_count: 24,
    embedding_count: 142,
    processing_time_ms: 41200,
  },
  {
    id: 'doc-pepper-001',
    title: 'Sweet & Chili Pepper Protection Reference',
    filename: 'pepper.pdf',
    crop: 'pepper',
    document_type: 'prevention',
    author: 'AVRDC World Vegetable Center',
    publication_year: 2023,
    source_organization: 'World Vegetable Center',
    keywords: ['pepper', 'anthracnose', 'bacterial leaf spot', 'thrips', 'mosaic virus'],
    description:
      'Prevention and treatment reference for anthracnose fruit rot, bacterial spot, Phytophthora root rot, and insect vectors in Capsicum spp.',
    storage_path: 'knowledge_base/pepper/prevention/pepper.pdf',
    file_size_bytes: 1990133,
    page_count: 54,
    upload_date: '2026-12-18T16:12:00Z',
    updated_at: '2026-12-18T16:14:35Z',
    status: 'INDEXED',
    chunk_count: 127,
    image_count: 21,
    embedding_count: 148,
    processing_time_ms: 44600,
  },
  {
    id: 'doc-apple-001',
    title: 'Apple Orchard Production & Scab Control Guide',
    filename: 'apple.pdf',
    crop: 'apple',
    document_type: 'treatment',
    author: 'Dr. H. Lindner & Orchard Advisory',
    publication_year: 2022,
    source_organization: 'Temperate Fruit Research Institute',
    keywords: ['apple', 'apple scab', 'powdery mildew', 'fire blight', 'pruning'],
    description:
      'Seasonal fungicide timing, canopy pruning for airflow, and copper/biological treatments for apple scab and fire blight.',
    storage_path: 'knowledge_base/apple/treatment/apple.pdf',
    file_size_bytes: 3267078,
    page_count: 78,
    upload_date: '2026-12-20T10:30:00Z',
    updated_at: '2026-12-20T10:33:12Z',
    status: 'PROCESSING',
    chunk_count: 96,
    image_count: 18,
    embedding_count: 64,
    processing_time_ms: 28400,
  },
  {
    id: 'doc-apple-002',
    title: 'Apple Pest Identification & Monitoring Field Guide',
    filename: 'Apple-Pest.pdf',
    crop: 'apple',
    document_type: 'pest_management',
    author: 'Entomology Extension Service',
    publication_year: 2024,
    source_organization: 'Regional IPM Network',
    keywords: ['apple', 'codling moth', 'aphids', 'spider mites', 'pheromone traps'],
    description:
      'Visual guide for scouting codling moth, rosy apple aphid, and spider mites using degree-day models and pheromone traps.',
    storage_path: 'knowledge_base/apple/pest/Apple-Pest.pdf',
    file_size_bytes: 1020300,
    page_count: 34,
    upload_date: '2026-12-22T13:50:00Z',
    updated_at: '2026-12-22T13:51:05Z',
    status: 'FAILED',
    chunk_count: 0,
    image_count: 0,
    embedding_count: 0,
    processing_time_ms: 9100,
    error_message:
      'Mock failure example: Image extraction timed out on page 17 (corrupted embedded XObject stream). Click Retry to reprocess.',
  },
];

export const INITIAL_MOCK_CHUNKS: VectorChunkRecord[] = [
  {
    chunk_id: 'chk-tom-001-p14-c2',
    document_id: 'doc-tomato-001',
    document_title: 'Tomato Production & Integrated Disease Guide',
    collection: 'agricultural_text',
    crop: 'tomato',
    document_type: 'crop_production',
    page_number: 14,
    section: '3.2 Late Blight (Phytophthora infestans)',
    source: 'Tomato.pdf',
    text: 'Late blight presents initially as pale green to water-soaked, irregularly shaped lesions on leaflet tips and margins. Under cool (15–22°C), humid (>90% RH) conditions, lesions rapidly enlarge into dark brown to black necrotic areas with a characteristic pale white downy growth on the abaxial leaf surface during early morning dew.',
    token_count: 68,
    created_at: '2026-12-10T09:18:10Z',
  },
  {
    chunk_id: 'chk-tom-002-p09-c1',
    document_id: 'doc-tomato-002',
    document_title: 'Vegetable Diseases — Integrated Disease Management (IDM)',
    collection: 'agricultural_text',
    crop: 'tomato',
    document_type: 'disease_management',
    page_number: 9,
    section: '2.1 Cultural & Preventive Control',
    source: 'Vegetable-diseases-IDM-A-5.pdf',
    text: 'Integrated management of tomato late blight combines resistant cultivars, certified disease-free transplants, wider plant spacing for canopy airflow, and drip irrigation rather than overhead sprinklers. Remove and destroy volunteer potato and tomato plants and infected debris outside the field border.',
    token_count: 56,
    created_at: '2026-12-12T14:23:45Z',
  },
  {
    chunk_id: 'chk-tom-001-p16-c1',
    document_id: 'doc-tomato-001',
    document_title: 'Tomato Production & Integrated Disease Guide',
    collection: 'agricultural_text',
    crop: 'tomato',
    document_type: 'crop_production',
    page_number: 16,
    section: '3.2.3 Fungicide Program & Resistance Management',
    source: 'Tomato.pdf',
    text: 'When disease forecasting alerts or local humidity exceed thresholds, alternate protectant fungicides (e.g., copper-based or mancozeb products per local label registration) with targeted translaminar/systemic active ingredients from different FRAC mode-of-action groups to prevent fungicide resistance. Always consult local agronomist guidance for approved rates and pre-harvest intervals.',
    token_count: 66,
    created_at: '2026-12-10T09:18:14Z',
  },
  {
    chunk_id: 'chk-mai-001-p28-c3',
    document_id: 'doc-maize-001',
    document_title: 'Maize Agronomy, Pests & Disease Handbook',
    collection: 'agricultural_text',
    crop: 'maize',
    document_type: 'extension_manual',
    page_number: 28,
    section: '4.1 Fall Armyworm (Spodoptera frugiperda) Scouting',
    source: 'maiz.pdf',
    text: 'Early whorl feeding by young larvae produces semi-transparent "window-pane" patches on maize leaves. Inspect 20 consecutive plants at 5 W-pattern locations per field; trigger targeted intervention when >20% of young plants show fresh whorl damage and live larvae are present.',
    token_count: 54,
    created_at: '2026-12-14T11:08:50Z',
  },
  {
    chunk_id: 'chk-pot-001-p21-c1',
    document_id: 'doc-potato-001',
    document_title: 'Potato Late Blight & Tuber Health Management',
    collection: 'agricultural_text',
    crop: 'potato',
    document_type: 'disease_management',
    page_number: 21,
    section: '3.4 Hilling and Harvest Hygiene',
    source: 'potato.pdf',
    text: 'Adequate soil hilling over developing tubers prevents spores washed off infected foliage from reaching the tubers. Before harvest, allow 14 days after haulm destruction so sporangia die on the surface and tuber skins set firmly, lowering late blight tuber rot in storage.',
    token_count: 55,
    created_at: '2026-12-16T08:42:30Z',
  },
  {
    chunk_id: 'chk-pep-001-p19-c2',
    document_id: 'doc-pepper-001',
    document_title: 'Sweet & Chili Pepper Protection Reference',
    collection: 'agricultural_text',
    crop: 'pepper',
    document_type: 'prevention',
    page_number: 19,
    section: '2.5 Anthracnose (Colletotrichum spp.)',
    source: 'pepper.pdf',
    text: 'Anthracnose causes sunken, circular lesions with concentric rings of salmon-colored spore masses on ripening pepper fruits. Rotate away from solanaceous crops for 3 years, stake plants to keep fruits off wet soil, and harvest promptly before over-ripening.',
    token_count: 48,
    created_at: '2026-12-18T16:14:12Z',
  },
  {
    chunk_id: 'img-tom-001-p14-f1',
    document_id: 'doc-tomato-001',
    document_title: 'Tomato Production & Integrated Disease Guide',
    collection: 'agricultural_images',
    crop: 'tomato',
    document_type: 'crop_production',
    page_number: 14,
    section: 'Figure 3.2',
    source: 'Tomato.pdf',
    text: 'VLM Caption: Tomato compound leaf showing irregular dark brown water-soaked late blight lesions along leaflet margins with white sporulation ring on underside.',
    image_caption: 'Figure 3.2 — Early and advanced foliar lesions of late blight on tomato.',
    image_path: 'knowledge_base/tomato/images/doc-tomato-001_p14_fig1.png',
    created_at: '2026-12-10T09:18:19Z',
  },
  {
    chunk_id: 'img-tom-002-p10-f2',
    document_id: 'doc-tomato-002',
    document_title: 'Vegetable Diseases — Integrated Disease Management (IDM)',
    collection: 'agricultural_images',
    crop: 'tomato',
    document_type: 'disease_management',
    page_number: 10,
    section: 'Figure 2.4',
    source: 'Vegetable-diseases-IDM-A-5.pdf',
    text: 'VLM Caption: Firm, greasy brown mottling on green tomato fruit pericarp characteristic of Phytophthora infestans fruit infection.',
    image_caption: 'Figure 2.4 — Late blight fruit lesions vs. early blight concentric target spots.',
    image_path: 'knowledge_base/tomato/images/doc-tomato-002_p10_fig2.png',
    created_at: '2026-12-12T14:23:55Z',
  },
  {
    chunk_id: 'img-mai-001-p29-f1',
    document_id: 'doc-maize-001',
    document_title: 'Maize Agronomy, Pests & Disease Handbook',
    collection: 'agricultural_images',
    crop: 'maize',
    document_type: 'extension_manual',
    page_number: 29,
    section: 'Figure 4.1',
    source: 'maiz.pdf',
    text: 'VLM Caption: Maize whorl leaves exhibiting ragged shot-hole chewing and sawdust-like frass from fall armyworm larvae.',
    image_caption: 'Figure 4.1 — Fall armyworm larval damage scoring scale (1–9).',
    image_path: 'knowledge_base/maize/images/doc-maize-001_p29_fig1.png',
    created_at: '2026-12-14T11:09:02Z',
  },
];

export const MOCK_RAG_IMAGES: RagRetrievedImage[] = [
  {
    image_id: 'img-tom-001-p14-f1',
    document_id: 'doc-tomato-001',
    document_title: 'Tomato Production & Integrated Disease Guide',
    crop: 'tomato',
    page_number: 14,
    caption: 'Figure 3.2 — Foliar lesions of late blight (Phytophthora infestans) on tomato.',
    image_path: 'knowledge_base/tomato/images/doc-tomato-001_p14_fig1.png',
    related_text:
      'Water-soaked dark margins with pale downy sporulation ring visible in humid morning conditions.',
    score: 0.91,
    thumbnail_url: makeDiagramPlaceholder('Tomato Late Blight', 'Page 14 · Fig. 3.2', '#dc2626'),
  },
  {
    image_id: 'img-tom-002-p10-f2',
    document_id: 'doc-tomato-002',
    document_title: 'Vegetable Diseases — Integrated Disease Management (IDM)',
    crop: 'tomato',
    page_number: 10,
    caption: 'Figure 2.4 — Diagnostic comparison: Late blight vs. Early blight lesions.',
    image_path: 'knowledge_base/tomato/images/doc-tomato-002_p10_fig2.png',
    related_text:
      'Irregular greasy lesions without concentric target rings distinguish late blight from Alternaria early blight.',
    score: 0.85,
    thumbnail_url: makeDiagramPlaceholder('IDM Lesion Comparison', 'Page 10 · Fig. 2.4', '#1a5d40'),
  },
  {
    image_id: 'img-mai-001-p29-f1',
    document_id: 'doc-maize-001',
    document_title: 'Maize Agronomy, Pests & Disease Handbook',
    crop: 'maize',
    page_number: 29,
    caption: 'Figure 4.1 — Fall armyworm larval damage scoring scale (1–9).',
    image_path: 'knowledge_base/maize/images/doc-maize-001_p29_fig1.png',
    related_text: 'Window-pane feeding and fresh whorl frass indicate active larval infestation.',
    score: 0.88,
    thumbnail_url: makeDiagramPlaceholder('Maize Whorl Damage', 'Page 29 · Fig. 4.1', '#d97706'),
  },
  {
    image_id: 'img-pot-001-p21-f1',
    document_id: 'doc-potato-001',
    document_title: 'Potato Late Blight & Tuber Health Management',
    crop: 'potato',
    page_number: 21,
    caption: 'Figure 3.5 — Proper soil hilling depth to protect tubers from late blight spores.',
    image_path: 'knowledge_base/potato/images/doc-potato-001_p21_f1.png',
    related_text: 'Cross-section showing minimum 10–12 cm soil cover above upper tubers.',
    score: 0.82,
    thumbnail_url: makeDiagramPlaceholder('Potato Hilling Guide', 'Page 21 · Fig. 3.5', '#7c3aed'),
  },
  {
    image_id: 'img-pep-001-p19-f1',
    document_id: 'doc-pepper-001',
    document_title: 'Sweet & Chili Pepper Protection Reference',
    crop: 'pepper',
    page_number: 19,
    caption: 'Figure 2.5 — Anthracnose sunken fruit lesions on mature Capsicum.',
    image_path: 'knowledge_base/pepper/images/doc-pepper-001_p19_f1.png',
    related_text: 'Concentric salmon spore masses form under warm wet canopies.',
    score: 0.84,
    thumbnail_url: makeDiagramPlaceholder('Pepper Anthracnose', 'Page 19 · Fig. 2.5', '#059669'),
  },
  {
    image_id: 'img-app-001-p18-f1',
    document_id: 'doc-apple-001',
    document_title: 'Apple Orchard Production & Scab Control Guide',
    crop: 'apple',
    page_number: 18,
    caption: 'Figure 3.1 — Velvety olive-green apple scab lesions on leaf surface.',
    image_path: 'knowledge_base/apple/images/doc-apple-001_p18_f1.png',
    related_text: 'Primary ascospore infections occur during prolonged spring leaf wetness.',
    score: 0.80,
    thumbnail_url: makeDiagramPlaceholder('Apple Scab Lesions', 'Page 18 · Fig. 3.1', '#2563eb'),
  },
];

export const STAGE_ORDER: PipelineStageKey[] = [
  'uploaded',
  'pdf_extraction',
  'text_processing',
  'image_extraction',
  'chunking',
  'embedding_generation',
  'chromadb_indexing',
  'completed',
];

export const STAGE_LABELS: Record<PipelineStageKey, string> = {
  uploaded: 'Uploaded',
  pdf_extraction: 'PDF Extraction',
  text_processing: 'Text Processing',
  image_extraction: 'Image Extraction',
  chunking: 'Chunking',
  embedding_generation: 'Embedding Generation',
  chromadb_indexing: 'ChromaDB Indexing',
  completed: 'Completed',
};

export function buildStagesForState(
  currentStage: PipelineStageKey,
  status: 'UPLOADED' | 'PROCESSING' | 'INDEXED' | 'FAILED',
  errorMessage?: string,
): PipelineStageState[] {
  const currentIdx = STAGE_ORDER.indexOf(currentStage);
  return STAGE_ORDER.map((key, idx) => {
    if (status === 'INDEXED') {
      return {
        key,
        label: STAGE_LABELS[key],
        status: 'completed',
        duration_ms: 1200 + idx * 1450,
      };
    }
    if (status === 'FAILED') {
      if (idx < currentIdx) {
        return { key, label: STAGE_LABELS[key], status: 'completed', duration_ms: 1100 + idx * 950 };
      }
      if (idx === currentIdx) {
        return {
          key,
          label: STAGE_LABELS[key],
          status: 'failed',
          duration_ms: 2100,
          detail: errorMessage,
        };
      }
      return { key, label: STAGE_LABELS[key], status: 'pending' };
    }
    if (status === 'UPLOADED') {
      return {
        key,
        label: STAGE_LABELS[key],
        status: idx === 0 ? 'completed' : 'pending',
        duration_ms: idx === 0 ? 450 : undefined,
      };
    }
    // PROCESSING
    if (idx < currentIdx) {
      return { key, label: STAGE_LABELS[key], status: 'completed', duration_ms: 1300 + idx * 1100 };
    }
    if (idx === currentIdx) {
      return { key, label: STAGE_LABELS[key], status: 'active' };
    }
    return { key, label: STAGE_LABELS[key], status: 'pending' };
  });
}
