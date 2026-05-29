# Tableau de Bord - Gestion des Stocks d'Imprimés

Application web conçue pour simplifier et centraliser la gestion des stocks de documents imprimés (flyers, cartes de visite, guides pratiques, etc.) pour plusieurs entités au sein de l'entreprise.

## Fonctionnalités

- **Gestion multi-entités :** Suivi séparé par entité au sein de l'entreprise.
- **Suivi en temps réel :** Calcul automatique du stock réel, du stock en commande et du stock prévisionnel.
- **Actions rapides :** Bouton de validation en un clic pour réceptionner les commandes partielles ou totales.
- **Historique détaillé :** Traçabilité complète de chaque mouvement (retrait, commande, perte, ajout manuel) avec horodatage, code couleur et commentaires.
- **Synchronisation Live :** Mise à jour instantanée des données sur tous les écrans connectés grâce aux WebSockets.

## Stack Technique

- **Frontend :** [React](https://reactjs.org/) + [TypeScript](https://www.typescriptlang.org/)
- **Build Tool :** [Vite](https://vitejs.dev/)
- **Styling :** [Tailwind CSS](https://tailwindcss.com/)
- **Backend & Base de données :** [Supabase](https://supabase.com/) (PostgreSQL + Realtime)
- **Hébergement :** [Vercel](https://vercel.com/)

## Installation en local

Si vous souhaitez faire tourner ce projet sur votre machine, suivez ces étapes :

### 1. Cloner le dépôt

```bash
git clone [https://github.com/VOTRE_PSEUDO/VOTRE_NOM_DE_REPO.git](https://github.com/VOTRE_PSEUDO/VOTRE_NOM_DE_REPO.git)
cd VOTRE_NOM_DE_REPO
```

### 2. Installer les dépendances

```bash
npm install
```

### 3. Configurer les variables d'environnement

Créez un fichier `.env` à la racine du projet et ajoutez vos clés Supabase (assurez-vous que ce fichier est bien ignoré par Git) :

```env
VITE_SUPABASE_URL=[https://votre-id-projet.supabase.co](https://votre-id-projet.supabase.co)
VITE_SUPABASE_ANON_KEY=votre-cle-anonyme-publique
```

### 4. Lancer le serveur de développement

```bash
npm run dev
```

L'application sera accessible sur `http://localhost:5173`.

## Structure de la base de données (Supabase)

L'application repose sur 3 tables principales :

1. **`entites`** : Les différentes marques ou sociétés (Cap, California...).
2. **`documents`** : L'inventaire des imprimés liés à chaque entité.
3. **`mouvements_stock`** : L'historique immuable de chaque variation de stock.
