export function newDocumentType(isTyreCentre: boolean, requested: string | undefined): "quote" | "invoice" {
  return isTyreCentre ? "quote" : requested === "invoice" ? "invoice" : "quote";
}
