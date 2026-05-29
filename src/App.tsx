import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

type Document = {
  id: number;
  nom: string;
  stock_reel: number;
  stock_en_commande: number;
};

type Entite = {
  id: number;
  nom: string;
  documents: Document[];
};

type Mouvement = {
  id: number;
  type_operation: string;
  quantite: number;
  commentaire: string;
  date_operation: string;
};

type TypeOperationUI =
  | "COMMANDE"
  | "RECEPTION"
  | "RETRAIT"
  | "PERTE"
  | "AJOUT_MANUEL";

function App() {
  const [entites, setEntites] = useState<Entite[]>([]);
  const [loading, setLoading] = useState(true);

  // Modale d'ajustement
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [documentSelectionne, setDocumentSelectionne] =
    useState<Document | null>(null);
  const [operation, setOperation] = useState<TypeOperationUI>("RETRAIT");
  const [quantite, setQuantite] = useState<number | "">("");
  const [commentaire, setCommentaire] = useState("");

  // Modale d'historique
  const [isHistoriqueOpen, setIsHistoriqueOpen] = useState(false);
  const [docHistorique, setDocHistorique] = useState<Document | null>(null);
  const [historique, setHistorique] = useState<Mouvement[]>([]);
  const [loadingHistorique, setLoadingHistorique] = useState(false);

  // Modale d'ajout de document
  const [isAddDocModalOpen, setIsAddDocModalOpen] = useState(false);
  const [entiteCibleId, setEntiteCibleId] = useState<number | null>(null);
  const [nouveauDocNom, setNouveauDocNom] = useState("");

  useEffect(() => {
    fetchData();
    const subscription = supabase
      .channel("ecoute-documents")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "documents" },
        () => {
          fetchData();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(subscription);
    };
  }, []);

  async function fetchData() {
    const { data, error } = await supabase
      .from("entites")
      .select(`id, nom, documents ( id, nom, stock_reel, stock_en_commande )`)
      .order("id");

    if (error) console.error("Erreur :", error);
    else setEntites((data as Entite[]) || []);

    setLoading(false);
  }

  // --- Fonction de suppression ---
  async function supprimerDocument(doc: Document) {
    const confirmer = window.confirm(
      `ATTENTION : Voulez-vous vraiment supprimer définitivement le document "${doc.nom}" ? \n\nCette action est irréversible et effacera également tout son historique.`,
    );
    if (!confirmer) return;

    const { error } = await supabase
      .from("documents")
      .delete()
      .eq("id", doc.id);

    if (error) {
      console.error("Erreur lors de la suppression :", error);
      alert("Erreur lors de la suppression du document.");
    } else {
      fermerHistorique();
      fetchData(); // Met à jour le tableau
    }
  }

  // --- Fonctions existantes ---
  async function validerAjoutDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!entiteCibleId || !nouveauDocNom.trim()) return;

    const { error } = await supabase.from("documents").insert({
      entite_id: entiteCibleId,
      nom: nouveauDocNom.trim(),
      stock_reel: 0,
      stock_en_commande: 0,
    });

    if (error) {
      if (error.code === "23505")
        alert("Ce document existe déjà pour cette entité.");
      else alert("Erreur lors de l'ajout du document.");
    } else {
      fermerAddDocModal();
      fetchData();
    }
  }

  function ouvrirAddDocModal(id: number) {
    setEntiteCibleId(id);
    setNouveauDocNom("");
    setIsAddDocModalOpen(true);
  }

  function fermerAddDocModal() {
    setIsAddDocModalOpen(false);
    setEntiteCibleId(null);
  }

  async function ouvrirHistorique(doc: Document) {
    setDocHistorique(doc);
    setIsHistoriqueOpen(true);
    setLoadingHistorique(true);

    const { data, error } = await supabase
      .from("mouvements_stock")
      .select("*")
      .eq("document_id", doc.id)
      .order("date_operation", { ascending: false });

    if (error) console.error("Erreur historique:", error);
    else setHistorique(data || []);

    setLoadingHistorique(false);
  }

  function fermerHistorique() {
    setIsHistoriqueOpen(false);
    setDocHistorique(null);
    setHistorique([]);
  }

  async function enregistrerMouvement(
    docActuel: Document,
    typeOpUI: TypeOperationUI,
    qte: number,
    com: string,
  ) {
    let nouveauStockReel = docActuel.stock_reel;
    let nouveauStockCommande = docActuel.stock_en_commande;
    let dbTypeOperation = typeOpUI as string;
    let commentaireFinal = com;

    if (typeOpUI === "COMMANDE") nouveauStockCommande += qte;
    else if (typeOpUI === "RECEPTION") {
      nouveauStockReel += qte;
      nouveauStockCommande = Math.max(0, nouveauStockCommande - qte);
    } else if (typeOpUI === "RETRAIT")
      nouveauStockReel = Math.max(0, nouveauStockReel - qte);
    else if (typeOpUI === "PERTE") {
      nouveauStockReel = Math.max(0, nouveauStockReel - qte);
      dbTypeOperation = "RETRAIT";
      commentaireFinal = com
        ? `[PERTE/ERREUR] ${com}`
        : `[PERTE/ERREUR] Retrait manuel`;
    } else if (typeOpUI === "AJOUT_MANUEL") nouveauStockReel += qte;

    const { error: errDoc } = await supabase
      .from("documents")
      .update({
        stock_reel: nouveauStockReel,
        stock_en_commande: nouveauStockCommande,
      })
      .eq("id", docActuel.id);
    if (errDoc) return alert("Erreur mise à jour document.");

    const { error: errMvmt } = await supabase.from("mouvements_stock").insert({
      document_id: docActuel.id,
      type_operation: dbTypeOperation,
      quantite: qte,
      commentaire: commentaireFinal,
    });
    if (errMvmt) console.error("Erreur historique :", errMvmt);
    else fetchData();
  }

  async function validerReceptionTotale(doc: Document) {
    if (doc.stock_en_commande <= 0) return;
    if (
      !window.confirm(
        `Valider la réception de ${doc.stock_en_commande} exemplaires de "${doc.nom}" ?`,
      )
    )
      return;
    await enregistrerMouvement(
      doc,
      "RECEPTION",
      doc.stock_en_commande,
      "Réception complète validée",
    );
  }

  async function validerFormulaire(e: React.FormEvent) {
    e.preventDefault();
    if (!documentSelectionne || !quantite || Number(quantite) <= 0) return;
    await enregistrerMouvement(
      documentSelectionne,
      operation,
      Number(quantite),
      commentaire,
    );
    fermerModal();
  }

  function ouvrirModal(doc: Document) {
    setDocumentSelectionne(doc);
    setOperation("RETRAIT");
    setQuantite("");
    setCommentaire("");
    setIsModalOpen(true);
  }

  function fermerModal() {
    setIsModalOpen(false);
    setDocumentSelectionne(null);
  }

  const getColorBadge = (type: string) => {
    switch (type) {
      case "COMMANDE":
        return "bg-blue-100 text-blue-800 border-blue-200";
      case "RECEPTION":
        return "bg-green-100 text-green-800 border-green-200";
      case "RETRAIT":
        return "bg-orange-100 text-orange-800 border-orange-200";
      case "AJOUT_MANUEL":
        return "bg-purple-100 text-purple-800 border-purple-200";
      default:
        return "bg-gray-100 text-gray-800 border-gray-200";
    }
  };

  if (loading)
    return (
      <div className="p-8 text-center text-gray-500">
        Chargement de l'inventaire...
      </div>
    );

  return (
    <div className="min-h-screen bg-gray-50 p-8 font-sans text-gray-800 relative">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-3xl font-bold text-gray-900 mb-8">
          Tableau de Bord - Stocks d'Imprimés
        </h1>

        <div className="space-y-8">
          {entites.map((entite) => (
            <div
              key={entite.id}
              className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden"
            >
              <div className="bg-gray-100 px-6 py-4 border-b border-gray-200 flex justify-between items-center">
                <h2 className="text-xl font-semibold text-gray-800">
                  {entite.nom}
                </h2>
                <button
                  onClick={() => ouvrirAddDocModal(entite.id)}
                  className="text-sm bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 px-3 py-1.5 rounded shadow-sm font-medium transition-colors"
                >
                  + Nouveau document
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-gray-50 text-gray-500 text-sm uppercase tracking-wider">
                      <th className="px-6 py-3 font-medium">Document</th>
                      <th className="px-6 py-3 font-medium text-center">
                        Stock Réel
                      </th>
                      <th className="px-6 py-3 font-medium text-center">
                        En Commande
                      </th>
                      <th className="px-6 py-3 font-medium text-center">
                        Prévisionnel
                      </th>
                      <th className="px-6 py-3 font-medium text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {!entite.documents || entite.documents.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-6 py-8 text-center text-gray-400 text-sm"
                        >
                          Aucun document pour le moment.
                        </td>
                      </tr>
                    ) : (
                      entite.documents.map((doc) => {
                        const previsionnel =
                          doc.stock_reel + doc.stock_en_commande;
                        const stockReelColor =
                          doc.stock_reel === 0
                            ? "text-red-500 font-bold"
                            : "text-gray-900";

                        return (
                          <tr
                            key={doc.id}
                            onClick={() => ouvrirHistorique(doc)}
                            className="hover:bg-gray-100 transition-colors cursor-pointer group"
                          >
                            <td className="px-6 py-4 text-sm font-medium">
                              <span className="text-gray-900 group-hover:text-blue-600 transition-colors font-semibold">
                                {doc.nom}
                              </span>
                            </td>
                            <td
                              className={`px-6 py-4 text-sm text-center ${stockReelColor}`}
                            >
                              {doc.stock_reel}
                            </td>
                            <td className="px-6 py-4 text-sm text-center text-blue-600 font-medium">
                              {doc.stock_en_commande > 0
                                ? `+ ${doc.stock_en_commande}`
                                : "-"}
                            </td>
                            <td className="px-6 py-4 text-sm text-center font-semibold text-gray-700">
                              {previsionnel}
                            </td>

                            <td className="px-6 py-4 text-sm text-right">
                              <div className="flex justify-end gap-2">
                                {doc.stock_en_commande > 0 && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      validerReceptionTotale(doc);
                                    }}
                                    className="bg-green-100 hover:bg-green-200 text-green-800 px-3 py-1.5 rounded text-sm transition-colors font-medium border border-green-200"
                                  >
                                    📦 Réceptionner
                                  </button>
                                )}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    ouvrirModal(doc);
                                  }}
                                  className="bg-gray-800 hover:bg-gray-900 text-white px-3 py-1.5 rounded text-sm transition-colors shadow-sm"
                                >
                                  Ajuster
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* --- MODALE D'AJOUT DE DOCUMENT --- */}
      {isAddDocModalOpen && entiteCibleId && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 cursor-pointer"
          onClick={fermerAddDocModal}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
              <h3 className="text-lg font-semibold text-gray-800">
                Ajouter un document
              </h3>
              <button
                onClick={fermerAddDocModal}
                className="text-gray-400 hover:text-gray-600 text-xl font-bold"
              >
                &times;
              </button>
            </div>

            <form onSubmit={validerAjoutDocument} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Nom du nouveau document
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={nouveauDocNom}
                  onChange={(e) => setNouveauDocNom(e.target.value)}
                  className="w-full border border-gray-300 rounded-md shadow-sm px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                  placeholder="Ex: Flyers V2, Dépliant publicitaire..."
                />
              </div>
              <div className="pt-4 flex justify-end gap-3 border-t border-gray-100 mt-6">
                <button
                  type="button"
                  onClick={fermerAddDocModal}
                  className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-gray-800 rounded-md hover:bg-gray-900 shadow-sm"
                >
                  Créer le document
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODALE D'AJUSTEMENT --- */}
      {isModalOpen && documentSelectionne && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 cursor-pointer"
          onClick={fermerModal}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
              <h3 className="text-lg font-semibold text-gray-800">
                Ajuster le stock
              </h3>
              <button
                onClick={fermerModal}
                className="text-gray-400 hover:text-gray-600 text-xl font-bold"
              >
                &times;
              </button>
            </div>

            <form onSubmit={validerFormulaire} className="p-6 space-y-4">
              <p className="text-sm text-gray-600 mb-4">
                Document :{" "}
                <span className="font-semibold text-gray-900">
                  {documentSelectionne.nom}
                </span>
              </p>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Type d'opération
                </label>
                <select
                  value={operation}
                  onChange={(e) =>
                    setOperation(e.target.value as TypeOperationUI)
                  }
                  className="w-full border border-gray-300 rounded-md shadow-sm px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="RETRAIT">
                    Donné aux commerciaux (Retrait)
                  </option>
                  <option value="COMMANDE">
                    Commandé chez l'imprimeur (Commande)
                  </option>
                  <option value="RECEPTION">
                    Récupération PARTIELLE de l'imprimeur
                  </option>
                  <option value="PERTE">Perte / Erreur (Retrait manuel)</option>
                  <option value="AJOUT_MANUEL">
                    Ajout manuel (Oubli / Inventaire)
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Quantité
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={quantite}
                  onChange={(e) => setQuantite(Number(e.target.value))}
                  className="w-full border border-gray-300 rounded-md shadow-sm px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                  placeholder="Ex: 50"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Commentaire (optionnel)
                </label>
                <input
                  type="text"
                  value={commentaire}
                  onChange={(e) => setCommentaire(e.target.value)}
                  className="w-full border border-gray-300 rounded-md shadow-sm px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500"
                  placeholder="Ex: Remis à Vincent, carton abîmé, etc."
                />
              </div>

              <div className="pt-4 flex justify-end gap-3 border-t border-gray-100 mt-6">
                <button
                  type="button"
                  onClick={fermerModal}
                  className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-gray-800 rounded-md hover:bg-gray-900 shadow-sm"
                >
                  Valider
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODALE D'HISTORIQUE --- */}
      {isHistoriqueOpen && docHistorique && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 cursor-pointer"
          onClick={fermerHistorique}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[80vh] cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            {/* L'en-tête de la modale avec le nouveau bouton rouge */}
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50 shrink-0">
              <div>
                <h3 className="text-lg font-semibold text-gray-800">
                  Historique des mouvements
                </h3>
                <p className="text-sm text-gray-500">{docHistorique.nom}</p>
              </div>
              <div className="flex items-center gap-4">
                <button
                  onClick={() => supprimerDocument(docHistorique)}
                  className="text-xs text-red-600 hover:text-red-700 font-medium px-3 py-1.5 border border-red-200 hover:bg-red-50 rounded transition-colors shadow-sm"
                >
                  Supprimer le document
                </button>
                <button
                  onClick={fermerHistorique}
                  className="text-gray-400 hover:text-gray-600 text-2xl font-bold ml-2"
                >
                  &times;
                </button>
              </div>
            </div>

            <div className="p-0 overflow-y-auto grow">
              {loadingHistorique ? (
                <div className="p-8 text-center text-gray-500">
                  Chargement de l'historique...
                </div>
              ) : historique.length === 0 ? (
                <div className="p-8 text-center text-gray-500">
                  Aucun mouvement enregistré pour ce document.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-white shadow-sm">
                    <tr className="bg-white text-gray-500 text-xs uppercase tracking-wider">
                      <th className="px-6 py-3 font-medium border-b">Date</th>
                      <th className="px-6 py-3 font-medium border-b">
                        Opération
                      </th>
                      <th className="px-6 py-3 font-medium text-center border-b">
                        Qté
                      </th>
                      <th className="px-6 py-3 font-medium border-b">
                        Commentaire
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {historique.map((mvt) => (
                      <tr key={mvt.id} className="hover:bg-gray-50">
                        <td className="px-6 py-3 text-sm text-gray-600">
                          {new Date(mvt.date_operation).toLocaleDateString(
                            "fr-FR",
                            {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            },
                          )}
                        </td>
                        <td className="px-6 py-3 text-sm">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border ${getColorBadge(mvt.type_operation)}`}
                          >
                            {mvt.type_operation}
                          </span>
                        </td>
                        <td className="px-6 py-3 text-sm font-semibold text-center text-gray-700">
                          {mvt.type_operation === "RETRAIT" ? "-" : "+"}
                          {mvt.quantite}
                        </td>
                        <td className="px-6 py-3 text-sm text-gray-600 italic">
                          {mvt.commentaire || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
