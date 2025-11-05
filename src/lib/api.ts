import axios from "axios";

// In dev: /api -> proxato da Vite a http://localhost:8080/api
// In altri ambienti puoi sovrascrivere con VITE_API_BASE_URL
const baseURL = import.meta.env.VITE_API_BASE_URL || "/api";

export const api = axios.create({
    baseURL: "/api",
  });
  
