interface ImportMetaEnv {
  /** Address of the TravelSphere API when it is not served from the same origin (e.g. https://api.travelsphere.example.ph). */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
