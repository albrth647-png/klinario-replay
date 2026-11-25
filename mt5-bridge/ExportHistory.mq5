//+------------------------------------------------------------------+
//|                                              ExportHistory.mq5   |
//|  Exporta velas M1 históricas a CSV para Klinario Replay            |
//|  Uso: arrastrar al gráfico, configurar parámetros, ejecutar       |
//+------------------------------------------------------------------+
#property copyright "Klinario Replay"
#property version   "1.00"
#property strict

input string   SymbolName   = "";        // Símbolo (vacío = símbolo actual del gráfico)
input datetime FromDate     = D'2024.01.01';  // Fecha inicial
input datetime ToDate       = D'2024.12.31';  // Fecha final
input string   OutputFile   = "Klinario_M1.csv";  // Nombre del archivo CSV
input int      ChunkSize    = 10000;     // Velas por bloque (para no saturar memoria)

//+------------------------------------------------------------------+
//| Expert initialization function                                   |
//+------------------------------------------------------------------+
int OnInit()
{
   string symbol = (SymbolName == "") ? _Symbol : SymbolName;
   
   Print("Exportando M1 de ", symbol, " desde ", TimeToString(FromDate), " hasta ", TimeToString(ToDate));
   
   // Verificar que el símbolo existe
   if(!SymbolSelect(symbol, true))
   {
      Print("ERROR: Símbolo no encontrado: ", symbol);
      return INIT_FAILED;
   }
   
   // Abrir archivo CSV
   string path = TerminalInfoString(TERMINAL_DATA_PATH) + "\\MQL5\\Files\\" + OutputFile;
   int handle = FileOpen(OutputFile, FILE_WRITE | FILE_CSV | FILE_ANSI, ',');
   if(handle == INVALID_HANDLE)
   {
      Print("ERROR: No se pudo abrir el archivo: ", OutputFile, " Error: ", GetLastError());
      return INIT_FAILED;
   }
   
   // Escribir cabecera
   FileWrite(handle, "time", "open", "high", "low", "close", "volume");
   
   // Descargar en bloques
   datetime current = FromDate;
   int totalBars = 0;
   
   while(current < ToDate)
   {
      datetime chunkEnd = current + ChunkSize * 60; // ChunkSize minutos
      if(chunkEnd > ToDate) chunkEnd = ToDate;
      
      MqlRates rates[];
      int copied = CopyRates(symbol, PERIOD_M1, current, chunkEnd, rates);
      
      if(copied > 0)
      {
         for(int i = 0; i < copied; i++)
         {
            // Convertir timestamp a formato ISO
            string timeStr = TimeToString(rates[i].time, TIME_DATE | TIME_SECONDS);
            // Reemplazar espacio por T y añadir Z
            StringReplace(timeStr, " ", "T");
            timeStr += "Z";
            
            FileWrite(handle, 
               timeStr,
               DoubleToString(rates[i].open, 5),
               DoubleToString(rates[i].high, 5),
               DoubleToString(rates[i].low, 5),
               DoubleToString(rates[i].close, 5),
               IntegerToString(rates[i].tick_volume)
            );
            totalBars++;
         }
         Print("Bloque: ", TimeToString(current), " → ", TimeToString(chunkEnd), " | ", copied, " velas");
      }
      else
      {
         int err = GetLastError();
         if(err != 0) Print("Advertencia: CopyRates devolvió ", copied, " para ", TimeToString(current), " Error: ", err);
      }
      
      current = chunkEnd;
      
      // Pequeña pausa para no saturar
      Sleep(100);
   }
   
   FileClose(handle);
   
   Print("=== EXPORTACIÓN COMPLETADA ===");
   Print("Símbolo: ", symbol);
   Print("Total velas: ", totalBars);
   Print("Archivo: ", OutputFile);
   Print("Ruta: ", path);
   Print("Importa este archivo en Klinario Replay desde la biblioteca.");
   
   // Eliminar el EA del gráfico (ya terminó)
   ExpertRemove();
   
   return INIT_SUCCEEDED;
}

//+------------------------------------------------------------------+
//| Expert deinitialization function                                 |
//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   Print("ExportHistory desactivado. Razón: ", reason);
}

//+------------------------------------------------------------------+
//| Expert tick function (no se usa)                                 |
//+------------------------------------------------------------------+
void OnTick()
{
   // No se necesita — la exportación se hace en OnInit
}