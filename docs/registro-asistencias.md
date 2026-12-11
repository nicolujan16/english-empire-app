# Registro de Asistencias (personal)

Asistencia de **secretarias** y **profesoras** (llaveros NFC) y los **recibos** de lo que cobra cada una.
Antes era un proyecto aparte (`asistencia-english-empire`, con su propio Firebase). Ahora vive dentro del panel de admin y usa la base `english-empire-2026`.

Las reglas de negocio (cómo se cobra, reemplazos, días especiales, fichadas, kiosco) siguen siendo las del documento original del sistema, copiado en [asistencia/sistemaContexto.md](asistencia/sistemaContexto.md), junto con su guía visual [asistencia/style.md](asistencia/style.md). Acá está **lo que cambió al integrarlo**.

## Rutas

| Ruta | Qué es | Quién la ve |
|---|---|---|
| `/admin/registro-asistencias` | Calendario del mes (`?periodo=YYYY-MM`) | Todos. Las secretarias lo ven sin métricas, sin montos y sin la parte de recibos |
| `/admin/registro-asistencias/recibos` | Vista previa y generación de recibos, y planilla de pagos | Solo director |
| `/admin/registro-asistencias/carga` | Carga de datos (`?tab=`) | Director: las 6 tabs. Secretarias: `registros` (como pedidos) y `feriados` |
| `/admin/registro-asistencias/lector` | Lector y llaveros | Todos. Solo el director corrige y asigna |
| `/admin/registro-asistencias/confirmaciones` | Pedidos de carga manual de las secretarias | Solo director (con el contador de pendientes en la pestaña) |

**Inicio del registro:** `ConfiguracionAsistencia/general.fechaInicio` ("YYYY-MM-DD"). La elige el director en Carga de datos; por defecto es `2026-11-01`.
- Antes de esa fecha no se esperan clases ni hay pendientes "sin registro", y el calendario y los recibos no dejan ir a meses anteriores.
- La carga manual no acepta días anteriores.
- No cambia los montos: el pago mensual y el valor por clase de los reemplazos salen de los horarios del mes completo.

**Motivo de cada corrección:** al cargar a mano una clase de su titular, el motivo se pide como "Motivo del registro manual" (ej.: se olvidó el llavero). Si la dio otra profesora (reemplazo), o si se edita algo ya registrado, se pide como "Motivo del cambio".

Los permisos de pantalla están en `lib/asistencia/permisos.ts`. **La protección real está en `firestore.rules`** (`isDirector()`).
"Director" = `Admins/{uid}.esDirector == true`. Cualquier otro usuario del panel (secretario o admin) ve la versión reducida.

## Modelo de datos

### Personas
- **Secretarias** → `Personal/{uid}`: `nombre, apellido, email, dni, rol: "secretaria", activo, llaveroUid, jornadaAbiertaId, ultimaFichadaEn`.
  - Son las cuentas del panel con `rol: "secretario"` (`Admins/{uid}`): el doc de `Personal` tiene **el mismo id** que su cuenta, igual que las profesoras con `Teachers`.
  - **Traer secretarias del panel** (Carga de personal): aparece mientras haya cuentas de secretario sin su doc en `Personal`. El director revisa el nombre y el apellido (en `Admins` están juntos y se separan por la última palabra) y se crean de una vez. El DNI se carga después.
  - Una secretaria nueva desde Carga de personal crea su cuenta del panel (Auth + `Admins` con rol secretario + mail para la contraseña) con `lib/services/adminsServices.ts`.
  - El email no se cambia desde el registro, porque es el de la cuenta. El `activo` del registro (si puede fichar) es independiente del `activo` de `Admins` (si puede entrar al panel).
- **Profesoras** → `Teachers/{uid}`: son las mismas cuentas del portal docente. No hay colección aparte.
  - Si se da de alta una profesora desde Carga de personal, se crea la cuenta (Auth + `Teachers` + mail para la contraseña) con `lib/services/teachersServices.ts`, igual que en Configuración.
  - El email no se cambia desde el registro, porque es el de la cuenta.
  - Sus cursos se asignan desde Carga de personal (ícono de libro o celda "Cursos"). El modal escribe en `Teachers.cursosAsignados`, igual que Configuración → Gestionar profesores, y guarda al instante.
  - El rol no cambia después del alta: secretarias y profesoras viven en colecciones distintas.
- **Secretaria que también es profesora** → `Personal/{uid}` + `Teachers/{uid}`, **con el mismo id**. Es una sola persona.
  - Se suma desde Carga de personal (ícono de birrete en la fila de la secretaria, `hacerTambienProfesora`): crea su `Teachers/{uid}` sin cuenta nueva, así entra al portal docente con su mismo email y contraseña. Después se le asignan cursos y días como a cualquier profesora.
  - En la web aparece una sola vez, como secretaria con `tambienProfesora: true` (lo arma `suscribirPersonal`). La API de la app de escritorio la manda una sola vez, como secretaria.
  - Ficha **su turno** con un solo llavero (`fichar.ts` busca primero en `Personal`). Su clase cuenta como **dada en su turno** si tiene una jornada que se superpone con la clase (`dadaEnSuTurno` en `calendario.ts`). No se guarda: se calcula, así si se corrige la jornada se recalcula. Si no la dio, el director la asigna a otra o la anula desde el calendario (eso sí se guarda y manda).
  - Editar sus datos o desactivarla actualiza también su doc de `Teachers`.
  - La API de la app de escritorio (`/api/asistencia/escritorio/datos`) agrega esas clases a `clases` (con `enSuTurno: true` y la llegada = entrada de su turno), así el itinerario las muestra como "Presente / En clase / Dictada" y no como "Sin registro" ni "Puede fichar". La lógica está en `lib/asistencia/turnos.ts`, compartida con el calendario.
- **`PersonalLiquidacion/{personalId}`** → `{ precioHora, alias, cbu }`. Solo director. Va aparte porque las secretarias leen `Personal`.
  - `precioHora`: solo secretarias (tab Precio/hora - Secretarias).
  - `alias` y `cbu` (CBU o CVU, 22 dígitos): de cualquiera, también profesoras (tab Datos bancarios). Las reglas validan el formato; vacío = `null`. Salen en la planilla de pagos.

### Cursos
- **`Cursos/{id}`** → los de Admin → Cursos. El registro solo los lee:
  - **Horarios:** se interpretan del mapa de texto (`{"Lunes": "18:00 - 19:30, 20:00 - 21:00"}`) en `lib/asistencia/cursosInstituto.ts`. Los horarios sin hora de fin o "A definir" **no generan clases esperadas**, y la tab Liquidación de cursos lo avisa.
  - **Vigencia:** sale de `inicioMes`/`finMes`, con el año del mes que se está mirando.
- **Profesoras del curso** → `Teachers.cursosAsignados`, la misma asignación de Configuración → Gestionar profesores. Cobran su pago mensual.
- **Días de cada una** → `Teachers.diasAsignados = { [cursoId]: [1, 3] }` (1 = lunes … 7 = domingo). Se reparten en Liquidación de cursos (`lib/asistencia/titulares.ts`):
  - Las **titulares de una clase** son las profesoras del curso que tienen ese día. Un día puede tener varias (dan juntas).
  - Si una profesora tiene el curso pero **no tiene días cargados** para ese curso, da todos los días. Así siguen funcionando las asignaciones anteriores y las que se hacen desde Configuración (que asigna el curso entero). El curso avisa "Falta repartir los días" si tiene dos o más profesoras en esa situación, y "Sin profesora" si queda un día sin titular.
  - Si da la clase una profesora que no tiene ese día, **es reemplazo**, aunque sea del curso. Su llavero le da "sin clase" ese día y el director la asigna desde el calendario.
  - Si una clase es reemplazo se calcula con las titulares actuales (no con lo que se guardó al registrarla): al repartir los días se recalcula todo el mes, y los recibos ya generados quedan "desactualizados".
  - Quitar un curso desde Carga de personal o Liquidación de cursos borra también sus días. Desde Configuración → Gestionar profesores no: si se vuelve a asignar, recupera los días viejos.
- **`CursosLiquidacion/{cursoId}`** → `{ montoFijo, porcentajes: {teacherUid: %} }`. Solo director.
  - Va aparte porque `Cursos` es de lectura pública.
  - **Alumnos (por mes):** son los alumnos con cuota del curso en el mes que se liquida, `Pendiente` o `Pagado` (las `Incobrable` no cuentan). Ver `lib/asistencia/alumnosDelMes.ts`.
    - Una sola consulta a `Cuotas` por mes (`anio` y `mes`), agrupada por `cursoId` y contando `alumnoId` distintos.
    - El que entra a mitad de mes (primera cuota proporcional) cuenta como alumno completo. Los becados (cuota de $0) también cuentan.
    - Así el recibo de noviembre usa los alumnos de noviembre aunque se genere en diciembre. Antes de generar los recibos de un mes, las cuotas de ese mes tienen que estar en orden (las de los alumnos que se fueron, borradas).
    - Ya no se corrige a mano: el `cantidadAlumnosManual` viejo se ignora y se borra al guardar el curso. Liquidación de cursos muestra los alumnos del mes actual (y los del mes elegido en el estimado).

### Registros y recibos
| Colección | Quién | Notas |
|---|---|---|
| `Jornadas`, `ClasesDictadas` | Leen todos; a mano escribe **solo el director** | Las secretarias mandan pedidos (`SolicitudesAsistencia`). Cada corrección exige motivo y queda en `historial` |
| `SolicitudesAsistencia` | Leen todos; crea quien pide; resuelve el director | Ver "Confirmaciones" |
| `DiasEspeciales`, `Fichadas`, `Reemplazos` | Todo el panel | Los feriados y días especiales siguen siendo directos |
| `RecibosPersonal/{personalId}_{YYYY-MM}` | Solo director | Antes `Recibos`. Tiene el cálculo (con porcentajes) y la `edicion` a mano |
| `RecibosPersonalImagenes/{id}` | Director + la dueña | Imagen JPG del recibo. Antes `RecibosImagenes` |
| `RecibosPersonalPublicados/{id}` | Director + la dueña | Resumen para "Mis recibos": período, número, fecha, nombre y total. Se publica junto con la imagen |
| `Contadores/recibos-YYYY`, `Llaveros`, `Cierres` | Director | |
| `ConfiguracionAsistencia/general` | Lee todo el panel, escribe el director | `fechaInicio` del registro |
| `Dispositivos` | Solo servidor | Tokens del kiosco |

Los nombres están centralizados en `COL` (`lib/asistencia/repositorio.ts`).

## Código

- `lib/asistencia/`: lógica pura (calendario, liquidación, feriados, recibo impreso) más los dos repositorios de Firestore y el hook `useDatosDelMes`.
- `components/admin/asistencia-personal/`: calendario, carga de datos y recibos.
- `app/admin/registro-asistencias/`: páginas y navegación de la sección.

## Confirmaciones (`/admin/registro-asistencias/confirmaciones`)

Las secretarias **no cargan asistencias directo**: lo normal es fichar con los llaveros. Lo que cargan, corrigen o anulan a mano (jornadas y clases, en Carga de datos → Registro o en el modal de clase del calendario) se manda como **pedido** y no cuenta hasta que el director lo aprueba. Código: `lib/asistencia/solicitudes.ts`.

- **Mismas pantallas:** reciben `repositorioConConfirmacion`, que en vez de escribir crea el pedido (con las mismas validaciones, así el error sale al pedir). El botón dice "Enviar pedido".
- **Tipos:** cargar, corregir o anular una jornada; registrar, cambiar o anular una clase; anular una clase "dada en su turno".
- **Pedido** (`SolicitudesAsistencia/{autoId}`): `tipo`, `datos` (todo para mostrarlo y aplicarlo; en una corrección, el antes y el después), `motivo`, `fecha`, `clave` (qué registro toca: no se puede pedir dos veces lo mismo mientras haya uno pendiente), `estado` (`Pendiente` → `Aprobada` / `Rechazada` / `Cancelada`), quién lo pidió (`solicitadaPorUid`, email y nombre), quién lo resolvió y cuándo, y el `comentario` del rechazo.
- **Director:** ve cada pedido con quién lo pidió, el detalle (antes → después, horas que suma, titular del día, si queda como reemplazo) y el motivo. Avisa si una secretaria pide sobre **su propia jornada** o se carga a sí misma como quien dio una clase.
  - **Aprobar:** aplica el cambio con las funciones de siempre y marca el pedido aprobado **en el mismo lote** (parámetro `extra` del repositorio). En el historial queda "Pedido por <secretaria>: <motivo>", hecho por el director.
  - Si el registro cambió desde que se pidió (lo fichó el llavero, alguien lo editó), no se aplica nada y lo avisa: se rechaza o se revisa.
  - **Rechazar:** con comentario opcional.
- **Secretarias:** en Carga de datos → Registro, en el día, ven los pedidos pendientes (de cualquiera) y pueden **cancelar los suyos**. También ven los suyos rechazados, con el comentario. Las filas con un pedido pendiente dicen "Pedido pendiente".
- **Feriados y días especiales** siguen siendo directos.
- **Reglas:** `Jornadas` y `ClasesDictadas` (y `Personal.jornadaAbiertaId`) solo las escribe a mano el director; los pedidos se crean pendientes y a nombre de quien pide, y después solo cambia el estado. **Hay que publicar las reglas junto con esta versión de la web**: con las reglas nuevas y la web vieja, las secretarias no pueden cargar; con la web nueva y las reglas viejas, los pedidos fallan.

## Puesta en marcha

1. Publicar `firestore.rules` en la consola de Firebase. Incluye un arreglo en `Admins`: un secretario ya no puede ponerse `esDirector: true`.
2. Crear el índice compuesto `Fichadas (resultado ASC, fecha ASC)`. Si falta, el calendario funciona igual, pero sin las fichadas para revisar, y muestra un aviso con el link para crearlo.
3. Verificar que el doc de `Admins` del director tenga `esDirector: true`.

## Lector y llaveros (`/admin/registro-asistencias/lector`)

La ve todo el panel; solo el director edita. Las secretarias **no tienen horario fijo**: cobran por las horas entre su entrada y su salida (las registra el lector o se cargan a mano).

- **Historial de registros:**
  - Muestra cada entrada y salida de secretarias (una fila por movimiento, sacada de `Jornadas`), cada clase registrada de profesoras (`ClasesDictadas`) y los avisos del lector (`Fichadas` que no generaron un movimiento: toque repetido, sin clase, llavero sin asignar…).
  - Filtros por fechas, tipo y persona.
  - Cada fila indica si vino del lector o se cargó a mano, y si está corregida, anulada o sin salida.
- **El director corrige movimientos de a uno** (`lib/asistencia/repositorioLector.ts`), siempre con motivo:
  - Agregar una entrada (hoy queda abierta para que el llavero la cierre) o una salida (cierra la última entrada sin salida del día).
  - Corregir la hora de una entrada o de una salida.
  - Anular una entrada (anula la jornada) o una salida (la jornada queda sin salida).
  - Marcar avisos como revisados.
  - Las clases se corrigen desde el calendario.
- **Llaveros:** aparecen solos la primera vez que se apoyan en el lector (`Llaveros/{UID de fábrica}`, con el número grabado 101…110). El director los asigna, los quita, los da de baja o los reactiva; el kiosco también puede asignarlos.
  - **Cargados de antemano** (botón temporal "Crear llaveros 101 a 110"): `Llaveros/num-101`… con `pendienteDeLectura: true`, porque todavía no se conoce su UID. Se pueden asignar igual.
  - **Regla para el kiosco:** si lee un UID desconocido cuyo número grabado tiene un pendiente (`num-{numero}`), en una transacción:
    1. Crear `Llaveros/{UID}` con los datos del pendiente (número, estado, `personalId`).
    2. Si estaba asignado, cambiar el `llaveroUid` de la persona (en `Personal` o `Teachers`) a ese UID.
    3. Borrar el pendiente.
    4. Seguir con el fichaje normal.

    Si el llavero no tiene el número grabado, se crea como llavero nuevo sin asignar.

## API para la aplicación de escritorio

La aplicación de escritorio no escribe en Firestore. Manda cada toque al servidor, y la lógica está en `lib/asistencia/servidor/fichar.ts` (las reglas de bloques en `lib/asistencia/bloques.ts`).

**Token de la computadora:**
- Es aleatorio (`eedisp_…`, 32 bytes) y se entrega una sola vez al vincular la computadora.
- En `Dispositivos` se guarda solo su huella SHA-256 (`tokenHash`), con `nombre`, `activo`, `creadoEn` y `ultimoContactoEn`. Las reglas no dejan leer ni escribir esa colección desde el navegador.

| Ruta | Auth | Qué hace |
|---|---|---|
| `POST /api/fichar` | `Bearer <token de la PC>` | Body: `{ idLocal, uid, numero?, horaDispositivo (ISO), offline }`. Devuelve `RespuestaFichada`. Los resultados de negocio van con 200; 401 = PC no vinculada o desactivada; 400 = pedido mal formado; 503 = reintentar |
| `GET /api/ping` | `Bearer <token de la PC>` | Prueba la conexión y actualiza el último contacto |
| `GET /api/asistencia/dispositivos` | `Bearer <ID token del director>` | Lista las computadoras |
| `POST /api/asistencia/dispositivos` | `Bearer <ID token del director>` | `{ nombre }` → vincula una PC y devuelve `{ id, nombre, token }` una sola vez |
| `POST /api/asistencia/dispositivos/estado` | `Bearer <ID token del director>` | `{ id, activo }` → desactiva o reactiva una PC |

**Comportamiento de `/api/fichar`:**
- Cada toque deja una `Fichada` en `Fichadas/{idLocal}`, con la respuesta guardada. Si se reenvía el mismo `idLocal`, devuelve la misma respuesta sin duplicar nada.
- Un toque offline usa la hora de la computadora; si es de hace más de 48 h, o del futuro, queda marcado con `revisarHora`.
- Llavero desconocido: se registra solo. Si coincide con un pendiente `num-{numero}`, se vincula.
- Secretarias: entrada y salida en `Jornadas`.
- Profesoras: un toque por bloque crea las `ClasesDictadas` del bloque. Solo cuentan las clases de los días que da ella.
- Antirrebote de 60 s.
- **Todavía no contempla `Reemplazos`:** una reemplazante queda como "sin clase" y el director lo corrige desde el calendario.
- Las computadoras se administran en la web: Lector y llaveros → Computadoras (solo el director).

## Auditoría (solo para el desarrollador)

Cada carga o corrección manual (jornadas, movimientos, clases, días especiales, llaveros, avisos revisados) escribe en el mismo batch un doc en `AuditoriaAsistencia`: acción, colección, id, motivo, detalle, `porUid`, `porEmail` y fecha.
- Las reglas permiten crearlo solo firmado por quien hace el cambio, y **nadie lo puede leer desde la app**: se consulta desde la consola de Firebase.
- **Importante:** si se publica una versión de la app con auditoría sin haber publicado las reglas nuevas, las cargas manuales fallan (el batch entero se rechaza).

## Cómo se calcula lo que cobra una profesora (`lib/asistencia/pagoCursos.ts`)

1. **Pago mensual** (lo que paga Juan) = monto fijo × cantidad de alumnos × porcentaje.
   - No usa los horarios ni depende de las clases que dio.
   - Si es titular de varios cursos, se suma lo de cada uno.
   - Ej.: Kinder A con Fio: 49.000 × 8 × 45% = **176.400**.
2. **Pago por clase (estimado)** = pago mensual ÷ clases que **ella** tiene en el curso en el mes.
   - Las clases del mes son los días del mes que caen en los días de la semana que da ella en el curso (todos los del curso si no se repartieron).
   - Cada día cuenta una vez, aunque tenga dos horarios, y aunque el horario no tenga hora de fin.
   - Los feriados se cuentan igual.
   - Ej.: lunes y miércoles en noviembre 2026 = 5 + 4 = 9 → 176.400 ÷ 9 = **19.600**. Si Fio da solo los lunes: 176.400 ÷ 5 = **35.280**.
   - Solo se usa para el valor de un reemplazo: se le descuenta a la titular y lo cobra la reemplazante.

## Cómo se arma el recibo de cada persona (`lib/asistencia/liquidacion.ts`)

Un solo recibo por persona y por mes (`RecibosPersonal/{personalId}_{YYYY-MM}`), armado por partes. Cada una tiene las que le tocan:

| Parte | Quién | Cuánto |
|---|---|---|
| Horas | Secretarias | Precio por hora × minutos de sus turnos, **menos el tiempo de su turno que estuvo dando una clase** (propia o de reemplazo) |
| Cursos | Titulares | Pago mensual de cada curso |
| Reemplazos | Cualquiera, también secretarias | Suma el valor de las clases que dio en lugar de la titular; resta las que le dieron a ella |

- Ej.: turno de 18 a 22 con clase de 19 a 20 → se pagan 3 horas de secretaria (más el pago del curso o el valor del reemplazo). Si la clase cae fuera del turno, no se descuenta nada.
- Solo se descuentan las clases que cuentan (Activas, no excluidas por un día especial, salvo "contar igual").
- **Secretarias como reemplazantes:** en "¿Quién dio la clase?" (calendario y Carga de datos → Registro) aparecen después de las profesoras. Siempre es reemplazo: se le descuenta el valor a la titular y lo cobra la secretaria.
- El recibo guarda todas las partes (`totalMinutos`, `minutosEnClase`, `precioHora`, `clases`, `cursos`, `reemplazos`). Los generados antes solo tienen las de su rol, y siguen "al día" mientras no cambie nada.
- Renglones impresos: "Secretaria" (horas que se pagan), un renglón por curso y los reemplazos agrupados.

## Planilla de pagos y recibos en $0 (pantalla Recibos)

- **Planilla de pagos:** en Recibos, el selector "Tarjetas / Planilla de pagos" muestra los mismos recibos como tabla, para que Juan vaya pagando de a uno: N° de recibo, apellido y nombre, DNI, alias / CBU (con botón para copiar) y total a cobrar. Agrupada en Secretarias, Profesoras y Otros (recibos manuales), con subtotales y total. Respeta el filtro elegido. Lógica en `lib/asistencia/planillaPagos.ts`.
  - El total es el de "Total a pagar": si el recibo se editó a mano, lo editado; si no, lo calculado hoy. Nombre y DNI, como salen en el recibo.
  - Los recibos sin generar o desactualizados se marcan (en pantalla con un aviso; impresos con `*`), porque el monto todavía puede cambiar.
  - **Imprimir planilla** (botón en la barra del filtro): `window.print()`. Sale solo la planilla (A4 vertical, `PlanillaImpresa`), con la firma del director al pie. El resto de la página va con `print:hidden`.
  - No se marca nada como pagado en el sistema: el control es la planilla en papel.
- **Datos bancarios:** del personal, en Carga de datos → Datos bancarios. De los recibos manuales, en el mismo recibo (`RecibosManuales.datosBancarios`, opcional, no se imprime en el recibo).
- **Recibos en $0:** se ocultan (tarjetas, planilla, KPIs e impresión) hasta que Juan toca "Ver recibos en $0". Es el caso de una secretaria que no vino en el mes. No se ocultan si el $0 es porque falta un precio, ni si ya hay un recibo generado por otro monto (el registro cambió y hay que revisarlo).

## Mis recibos (cada persona ve los suyos)

- **Profesoras:** en el inicio del portal docente, sección "Mis recibos de sueldo". Se buscan por `personalId == uid` (su doc de `Teachers`).
- **Secretarias:** en el panel de admin, "Mis recibos" (solo para el rol `secretario`, en `/admin/mis-recibos`). Se buscan por `personalId == uid` de su cuenta del panel (es el id de su doc de `Personal`). Las reglas también aceptan el email de la cuenta, para recibos de secretarias cargadas antes con otro id.
- **Secretaria que también es profesora:** ve el mismo recibo en los dos lados (panel y portal docente), porque los dos buscan por su uid.
- Se leen de `RecibosPersonalPublicados`, que no tiene porcentajes ni montos fijos. Se publica recién cuando se guarda la imagen, así que siempre corresponde a una imagen lista.

## Recibo impreso y edición a mano

- El recibo no imprime el porcentaje de la profesora. Cada curso es un renglón: "KINDER A", "8 AL", lo que le toca por alumno y el total.
- **Editar recibo:** el director puede cambiar todo lo que se imprime (nombre, DNI, fecha de emisión y renglones), salvo el número, que es correlativo.
  - El total es la suma de los renglones; para descontar algo se pone el total en negativo.
  - Se guarda en `RecibosPersonal.edicion` y se genera la imagen con eso.
  - El recibo queda marcado "Editado a mano", y lo que se paga es `edicion.total` (`totalDelRecibo`).
- Lo calculado se guarda igual: si después cambia el registro, el recibo aparece "desactualizado".
  - "Volver a generar" descarta la edición, previa confirmación.
  - "Editar recibo" la mantiene y avisa si el cálculo cambió.
- Las reglas (`puedeVerRecibo` en `firestore.rules`) solo dejan leer los propios. Las secretarias tienen que estar activas en `Admins`.
- Código: `lib/asistencia/misRecibos.ts` y `components/recibos-personal/MisRecibos.tsx`.

## Pendiente (fases del sistema original)

- Kiosco (`/kiosco`) y API (`POST /api/fichar`, `GET /api/ping`): se hacen en esta misma app, reutilizando `lib/firebaseAdmin.ts`.
- Pantalla de llaveros, reemplazos y días especiales parciales.
- Envío de recibos por email.
