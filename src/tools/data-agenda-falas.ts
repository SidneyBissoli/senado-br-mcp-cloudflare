import { z } from "zod";
import { paraCompacta } from "../utils/janela.js";

// Aceitar só as duas grafias antes de remover hífens. Os handlers conferem
// calendário e período antes de usar a data na URL, no cache ou nos filtros.
export const dataAgendaFalas = z.string().regex(/^(?:\d{8}|\d{4}-\d{2}-\d{2})$/).transform(paraCompacta);
