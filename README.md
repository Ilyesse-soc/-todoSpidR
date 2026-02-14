# todoSpidR

App todo SpidR (une page HTML) + serveur Node.js sans dépendances qui stocke les tâches dans un JSON partagé.

## Lancer en local

- Prérequis: Node.js ≥ 18
- Commande:

```bash
npm start
```

Puis ouvre:
- http://localhost:8787/

## Mettre en ligne (Render) — recommandé

Objectif: avoir **le même tableau de tâches** sur plusieurs téléphones (donc avec l'API).

### 1) Créer le service

- Render → **New** → **Web Service**
- Connecte le repo GitHub: `Ilyesse-soc/-todoSpidR`
- **Environment**: Node
- **Build Command**: (laisser vide)
- **Start Command**:

```bash
node server.js
```

Render fournit automatiquement la variable d'env `PORT`.

### 2) Activer la persistance (important)

Sinon, les tâches risquent de se réinitialiser lors d'un redeploy.

- Dans Render → service → **Disks** → Add Disk
- Mount path (exemple): `/var/data`
- Taille: 1GB (ou plus)

Puis dans **Environment Variables** ajoute:
- `SPIDR_DATA_DIR` = `/var/data`

### 3) Ouvrir le site

Quand le déploiement est OK, Render te donne une URL du type:
- `https://<ton-service>.onrender.com/`

## Notes

- La page demande des **initiales** (AB, JS, etc.) au premier changement, et signe les modifications.
- Les tâches sont stockées côté serveur dans `spidr_tasks_v1.json` dans le dossier défini par `SPIDR_DATA_DIR`.
