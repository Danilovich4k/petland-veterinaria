/**
 * Pet Land — Catálogo Geográfico Oficial de Chile (16 Regiones y Comunas)
 * Utilidad reutilizable para normalización y formularios de dirección
 */

(function (global) {
  'use strict';

  const REGIONES_Y_COMUNAS = [
    {
      region: "Región de Arica y Parinacota",
      numero_romano: "XV",
      comunas: [
        "Arica",
        "Camarones",
        "Putre",
        "General Lagos"
      ]
    },
    {
      region: "Región de Tarapacá",
      numero_romano: "I",
      comunas: [
        "Iquique",
        "Alto Hospicio",
        "Pozo Almonte",
        "Camiña",
        "Colchane",
        "Huara",
        "Pica"
      ]
    },
    {
      region: "Región de Antofagasta",
      numero_romano: "II",
      comunas: [
        "Antofagasta",
        "Mejillones",
        "Sierra Gorda",
        "Taltal",
        "Calama",
        "Ollagüe",
        "San Pedro de Atacama",
        "Tocopilla",
        "María Elena"
      ]
    },
    {
      region: "Región de Atacama",
      numero_romano: "III",
      comunas: [
        "Copiapó",
        "Caldera",
        "Tierra Amarilla",
        "Chañaral",
        "Diego de Almagro",
        "Vallenar",
        "Alto del Carmen",
        "Freirina",
        "Huasco"
      ]
    },
    {
      region: "Región de Coquimbo",
      numero_romano: "IV",
      comunas: [
        "La Serena",
        "Coquimbo",
        "Andacollo",
        "La Higuera",
        "Paihuano",
        "Vicuña",
        "Illapel",
        "Canela",
        "Los Vilos",
        "Salamanca",
        "Ovalle",
        "Combarbalá",
        "Monte Patria",
        "Punitaqui",
        "Río Hurtado"
      ]
    },
    {
      region: "Región de Valparaíso",
      numero_romano: "V",
      comunas: [
        "Valparaíso",
        "Casablanca",
        "Concón",
        "Juan Fernández",
        "Puchuncaví",
        "Quintero",
        "Viña del Mar",
        "Isla de Pascua",
        "Los Andes",
        "Calle Larga",
        "Rinconada",
        "San Esteban",
        "La Ligua",
        "Cabildo",
        "Papudo",
        "Petorca",
        "Zapallar",
        "Quillota",
        "La Calera",
        "Hijuelas",
        "La Cruz",
        "Nogales",
        "San Antonio",
        "Algarrobo",
        "Cartagena",
        "El Quisco",
        "El Tabo",
        "Santo Domingo",
        "San Felipe",
        "Catemu",
        "Llaillay",
        "Panquehue",
        "Putaendo",
        "Santa María",
        "Quilpué",
        "Limache",
        "Olmué",
        "Villa Alemana"
      ]
    },
    {
      region: "Región Metropolitana de Santiago",
      numero_romano: "RM",
      comunas: [
        "Santiago",
        "Cerrillos",
        "Cerro Navia",
        "Conchalí",
        "El Bosque",
        "Estación Central",
        "Huechuraba",
        "Independencia",
        "La Cisterna",
        "La Florida",
        "La Granja",
        "La Pintana",
        "La Reina",
        "Las Condes",
        "Lo Barnechea",
        "Lo Espejo",
        "Lo Prado",
        "Macul",
        "Maipú",
        "Ñuñoa",
        "Pedro Aguirre Cerda",
        "Peñalolén",
        "Providencia",
        "Pudahuel",
        "Quilicura",
        "Quinta Normal",
        "Recoleta",
        "Renca",
        "San Joaquín",
        "San Miguel",
        "San Ramón",
        "Vitacura",
        "Puente Alto",
        "Pirque",
        "San José de Maipo",
        "Colina",
        "Lampa",
        "Tiltil",
        "San Bernardo",
        "Buin",
        "Calera de Tango",
        "Paine",
        "Melipilla",
        "Alhué",
        "Curacaví",
        "María Pinto",
        "San Pedro",
        "Talagante",
        "El Monte",
        "Isla de Maipo",
        "Padre Hurtado",
        "Peñaflor"
      ]
    },
    {
      region: "Región del Libertador General Bernardo O'Higgins",
      numero_romano: "VI",
      comunas: [
        "Rancagua",
        "Codegua",
        "Coinco",
        "Coltauco",
        "Doñihue",
        "Graneros",
        "Las Cabras",
        "Machalí",
        "Malloa",
        "Mostazal",
        "Olivar",
        "Peumo",
        "Pichidegua",
        "Quinta de Tilcoco",
        "Rengo",
        "Requínoa",
        "San Vicente",
        "Pichilemu",
        "La Estrella",
        "Litueche",
        "Marchihue",
        "Navidad",
        "Paredones",
        "San Fernando",
        "Chépica",
        "Chimbarongo",
        "Lolol",
        "Nancagua",
        "Palmilla",
        "Peralillo",
        "Placilla",
        "Pumanque",
        "Santa Cruz"
      ]
    },
    {
      region: "Región del Maule",
      numero_romano: "VII",
      comunas: [
        "Talca",
        "Constitución",
        "Curepto",
        "Empedrado",
        "Maule",
        "Pelarco",
        "Pencahue",
        "Río Claro",
        "San Clemente",
        "San Rafael",
        "Cauquenes",
        "Chanco",
        "Pelluhue",
        "Curicó",
        "Hualañé",
        "Licantén",
        "Molina",
        "Rauco",
        "Romeral",
        "Sagrada Familia",
        "Teno",
        "Vichuquén",
        "Linares",
        "Colbún",
        "Longaví",
        "Parral",
        "Retiro",
        "San Javier",
        "Villa Alegre",
        "Yerbas Buenas"
      ]
    },
    {
      region: "Región de Ñuble",
      numero_romano: "XVI",
      comunas: [
        "Chillán",
        "Bulnes",
        "Cobquecura",
        "Coelemu",
        "Coihueco",
        "Chillán Viejo",
        "El Carmen",
        "Ninhue",
        "Ñiquén",
        "Pemuco",
        "Pinto",
        "Portezuelo",
        "Quillón",
        "Quirihue",
        "Ránquil",
        "San Carlos",
        "San Fabián",
        "San Ignacio",
        "San Nicolás",
        "Treguaco",
        "Yungay"
      ]
    },
    {
      region: "Región del Biobío",
      numero_romano: "VIII",
      comunas: [
        "Concepción",
        "Coronel",
        "Chiguayante",
        "Florida",
        "Hualqui",
        "Lota",
        "Penco",
        "San Pedro de la Paz",
        "Santa Juana",
        "Talcahuano",
        "Tomé",
        "Hualpén",
        "Lebu",
        "Arauco",
        "Cañete",
        "Contulmo",
        "Curanilahue",
        "Los Álamos",
        "Tirúa",
        "Los Ángeles",
        "Antuco",
        "Alto Biobío",
        "Cabrero",
        "Laja",
        "Mulchén",
        "Nacimiento",
        "Negrete",
        "Quilaco",
        "Quilleco",
        "San Rosendo",
        "Santa Bárbara",
        "Tucapel",
        "Yumbel"
      ]
    },
    {
      region: "Región de La Araucanía",
      numero_romano: "IX",
      comunas: [
        "Temuco",
        "Carahue",
        "Cunco",
        "Curarrehue",
        "Freire",
        "Galvarino",
        "Gorbea",
        "Lautaro",
        "Loncoche",
        "Melipeuco",
        "Nueva Imperial",
        "Padre Las Casas",
        "Perquenco",
        "Pitrufquén",
        "Pucón",
        "Saavedra",
        "Teodoro Schmidt",
        "Toltén",
        "Vilcún",
        "Villarrica",
        "Cholchol",
        "Angol",
        "Collipulli",
        "Curacautín",
        "Ercilla",
        "Lonquimay",
        "Los Sauces",
        "Lumaco",
        "Purén",
        "Renaico",
        "Traiguén",
        "Victoria"
      ]
    },
    {
      region: "Región de Los Ríos",
      numero_romano: "XIV",
      comunas: [
        "Valdivia",
        "Corral",
        "Lanco",
        "Los Lagos",
        "Máfil",
        "Mariquina",
        "Paillaco",
        "Panguipulli",
        "La Unión",
        "Futrono",
        "Lago Ranco",
        "Río Bueno"
      ]
    },
    {
      region: "Región de Los Lagos",
      numero_romano: "X",
      comunas: [
        "Puerto Montt",
        "Calbuco",
        "Cochamó",
        "Fresia",
        "Frutillar",
        "Los Muermos",
        "Llanquihue",
        "Maullín",
        "Puerto Varas",
        "Castro",
        "Ancud",
        "Chonchi",
        "Curaco de Vélez",
        "Dalcahue",
        "Puqueldón",
        "Queilén",
        "Quellón",
        "Quemchi",
        "Quinchao",
        "Osorno",
        "Puerto Octay",
        "Purranque",
        "Puyehue",
        "Río Negro",
        "San Juan de la Costa",
        "San Pablo",
        "Chaitén",
        "Futaleufú",
        "Hualaihué",
        "Palena"
      ]
    },
    {
      region: "Región de Aysén del General Carlos Ibáñez del Campo",
      numero_romano: "XI",
      comunas: [
        "Coyhaique",
        "Lago Verde",
        "Aysén",
        "Cisnes",
        "Guaitecas",
        "Cochrane",
        "O'Higgins",
        "Tortel",
        "Chile Chico",
        "Río Ibáñez"
      ]
    },
    {
      region: "Región de Magallanes y de la Antártica Chilena",
      numero_romano: "XII",
      comunas: [
        "Punta Arenas",
        "Laguna Blanca",
        "Río Verde",
        "San Gregorio",
        "Cabo de Hornos",
        "Antártica",
        "Porvenir",
        "Primavera",
        "Timaukel",
        "Natales",
        "Torres del Paine"
      ]
    }
  ];

  function normalizarTexto(str) {
    if (!str) return '';
    return String(str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  const ChileGeo = {
    getAllData() {
      return REGIONES_Y_COMUNAS;
    },

    getRegiones() {
      return REGIONES_Y_COMUNAS.map(item => item.region);
    },

    getComunasByRegion(nombreRegion) {
      if (!nombreRegion) return [];
      const normReg = normalizarTexto(nombreRegion);
      const found = REGIONES_Y_COMUNAS.find(item => normalizarTexto(item.region) === normReg);
      return found ? found.comunas : [];
    },

    findRegionByComuna(nombreComuna) {
      if (!nombreComuna) return null;
      const normComuna = normalizarTexto(nombreComuna);
      for (const item of REGIONES_Y_COMUNAS) {
        const hasComuna = item.comunas.some(c => normalizarTexto(c) === normComuna);
        if (hasComuna) {
          return item.region;
        }
      }
      return null;
    },

    populateRegionesSelect(selectEl, defaultRegion = "Región Metropolitana de Santiago") {
      if (!selectEl) return;
      selectEl.innerHTML = '<option value="">Seleccione región...</option>';
      REGIONES_Y_COMUNAS.forEach(item => {
        const opt = document.createElement('option');
        opt.value = item.region;
        opt.textContent = item.region;
        if (defaultRegion && normalizarTexto(item.region) === normalizarTexto(defaultRegion)) {
          opt.selected = true;
        }
        selectEl.appendChild(opt);
      });
    },

    updateComunasSelect(regionName, selectEl, defaultComuna = "") {
      if (!selectEl) return;
      selectEl.innerHTML = '<option value="">Seleccione comuna...</option>';
      const comunas = this.getComunasByRegion(regionName);
      if (!comunas || comunas.length === 0) {
        selectEl.disabled = true;
        return;
      }
      selectEl.disabled = false;
      const normDef = normalizarTexto(defaultComuna);
      comunas.forEach(comuna => {
        const opt = document.createElement('option');
        opt.value = comuna;
        opt.textContent = comuna;
        if (defaultComuna && normalizarTexto(comuna) === normDef) {
          opt.selected = true;
        }
        selectEl.appendChild(opt);
      });
    },

    setupCascadingSelects(regionSelectEl, comunaSelectEl, initialRegion = "Región Metropolitana de Santiago", initialComuna = "Puente Alto") {
      if (!regionSelectEl || !comunaSelectEl) return;

      this.populateRegionesSelect(regionSelectEl, initialRegion);
      this.updateComunasSelect(regionSelectEl.value, comunaSelectEl, initialComuna);

      regionSelectEl.onchange = () => {
        const selectedRegion = regionSelectEl.value;
        this.updateComunasSelect(selectedRegion, comunaSelectEl, "");
      };
    }
  };

  global.ChileGeo = ChileGeo;
})(typeof window !== 'undefined' ? window : this);
