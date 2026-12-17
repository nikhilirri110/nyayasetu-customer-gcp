/**
 * Reusable DOCX export/import utilities for editor components
 * Provides functions to export HTML content to DOCX and import DOCX files
 */

import { htmlToOoxml, ooxmlToHtml } from './ooxml-utils';

/**
 * Exports HTML content to a DOCX file and triggers download
 * @param htmlContent - The HTML content from the editor
 * @param filename - Optional filename (without extension)
 */
export async function exportToDocx(htmlContent: string, filename: string = 'document'): Promise<void> {
  try {
    // Convert HTML to DOCX blob
    const blob = await htmlToOoxml(htmlContent);
    
    // Create download link
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    
    // Ensure filename ends with .docx
    const finalFilename = filename.endsWith('.docx') ? filename : `${filename}.docx`;
    link.download = finalFilename;
    
    // Trigger download
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    // Clean up the object URL after a short delay
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 100);
  } catch (error) {
    console.error('Error exporting to DOCX:', error);
    throw new Error(`Failed to export document: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Imports a DOCX file and converts it to HTML
 * @param file - The DOCX file to import
 * @returns Promise resolving to the HTML content
 */
export async function importFromDocx(file: File): Promise<string> {
  try {
    // Validate file type
    const validTypes = [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
    ];
    
    const isValidType = validTypes.includes(file.type) || 
                       file.name.toLowerCase().endsWith('.docx') ||
                       file.name.toLowerCase().endsWith('.doc');
    
    if (!isValidType) {
      throw new Error('Invalid file type. Please select a .docx or .doc file.');
    }
    
    // Convert DOCX to HTML
    const html = await ooxmlToHtml(file);
    return html;
  } catch (error) {
    console.error('Error importing from DOCX:', error);
    throw new Error(`Failed to import document: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Creates a file input element for DOCX import
 * @param onFileSelected - Callback when a file is selected
 * @returns The created file input element
 */
export function createDocxFileInput(onFileSelected: (file: File) => void): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword';
  input.style.display = 'none';
  
  input.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (file) {
      onFileSelected(file);
    }
    // Reset input so the same file can be selected again
    input.value = '';
  });
  
  return input;
}
