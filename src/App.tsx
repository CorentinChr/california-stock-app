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

// Utilitaire pour formater la date actuelle au format attendu par <input type="datetime-local">
const getLocalDatetimeStr = () => {
  const now = new Date();
  const tzOffset = now.getTimezoneOffset() * 60000; // Décalage du fuseau horaire en millisecondes
  return new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
};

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
  const [dateOperation, setDateOperation] = useState(""); //Permet de mettre une date personnalisée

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

  // --- Suppression intelligente d'une ligne d'historique ---
  async function supprimerMouvement(mvt: Mouvement) {
    if (!docHistorique) return;

    const confirmer = window.confirm(
      `Voulez-vous supprimer cette opération ?\n\nLe stock sera automatiquement recalculé pour annuler cette action.`,
    );
    if (!confirmer) return;

    // 1. Calcul du nouveau stock (Annulation de l'opération)
    let nouveauStockReel = docHistorique.stock_reel;
    let nouveauStockCommande = docHistorique.stock_en_commande;

    if (mvt.type_operation === "COMMANDE") {
      nouveauStockCommande = Math.max(0, nouveauStockCommande - mvt.quantite);
    } else if (mvt.type_operation === "RECEPTION") {
      nouveauStockReel = Math.max(0, nouveauStockReel - mvt.quantite);
      nouveauStockCommande += mvt.quantite;
    } else if (
      mvt.type_operation === "RETRAIT" ||
      mvt.type_operation === "PERTE"
    ) {
      // Pour une perte ou un retrait annulé, on remet le stock
      nouveauStockReel += mvt.quantite;
    } else if (mvt.type_operation === "AJOUT_MANUEL") {
      nouveauStockReel = Math.max(0, nouveauStockReel - mvt.quantite);
    }

    // 2. Mise à jour du document avec les stocks corrigés
    const { error: errDoc } = await supabase
      .from("documents")
      .update({
        stock_reel: nouveauStockReel,
        stock_en_commande: nouveauStockCommande,
      })
      .eq("id", docHistorique.id);

    if (errDoc) {
      alert("Erreur lors de la mise à jour du document.");
      return;
    }

    // 3. Suppression de la ligne dans l'historique
    const { error: errDel } = await supabase
      .from("mouvements_stock")
      .delete()
      .eq("id", mvt.id);

    if (errDel) {
      console.error("Erreur suppression historique :", errDel);
      alert("Erreur lors de la suppression du mouvement.");
    } else {
      // Rafraîchir les données
      fetchData();
      // Mettre à jour l'état local de la modale historique
      const updatedDoc = {
        ...docHistorique,
        stock_reel: nouveauStockReel,
        stock_en_commande: nouveauStockCommande,
      };
      setDocHistorique(updatedDoc);
      ouvrirHistorique(updatedDoc);
    }
  }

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
      fetchData();
    }
  }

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

  // --- NOUVEAU : Prise en charge de la date personnalisée ---
  async function enregistrerMouvement(
    docActuel: Document,
    typeOpUI: TypeOperationUI,
    qte: number,
    com: string,
    dateOpStr: string,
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

    // Insertion avec la date choisie par l'utilisateur
    const { error: errMvmt } = await supabase.from("mouvements_stock").insert({
      document_id: docActuel.id,
      type_operation: dbTypeOperation,
      quantite: qte,
      commentaire: commentaireFinal,
      date_operation: new Date(dateOpStr).toISOString(), // Conversion au format base de données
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

    // Pour une action rapide, on prend l'heure exacte du clic
    await enregistrerMouvement(
      doc,
      "RECEPTION",
      doc.stock_en_commande,
      "Réception complète validée",
      getLocalDatetimeStr(),
    );
  }

  async function validerFormulaire(e: React.FormEvent) {
    e.preventDefault();
    if (
      !documentSelectionne ||
      !quantite ||
      Number(quantite) <= 0 ||
      !dateOperation
    )
      return;
    await enregistrerMouvement(
      documentSelectionne,
      operation,
      Number(quantite),
      commentaire,
      dateOperation,
    );
    fermerModal();
  }

  function ouvrirModal(doc: Document) {
    setDocumentSelectionne(doc);
    setOperation("RETRAIT");
    setQuantite("");
    setCommentaire("");
    setDateOperation(getLocalDatetimeStr()); // Initialise avec la date/heure de l'instant T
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

              {/* NOUVEAU : Champ Date d'opération */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Date et heure de l'opération
                </label>
                <input
                  type="datetime-local"
                  required
                  value={dateOperation}
                  onChange={(e) => setDateOperation(e.target.value)}
                  className="w-full border border-gray-300 rounded-md shadow-sm px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500 bg-gray-50"
                />
              </div>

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
                      <th className="px-6 py-3 font-medium border-b text-right">
                        Action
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

                        {/* NOUVEAU : Bouton pour supprimer une ligne spécifique */}
                        <td className="px-6 py-3 text-sm text-right">
                          <button
                            onClick={() => supprimerMouvement(mvt)}
                            className="text-gray-400 hover:text-red-600 transition-colors p-1"
                            title="Supprimer et annuler cette opération"
                          >
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              className="h-4 w-4"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                              />
                            </svg>
                          </button>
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
