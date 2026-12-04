import { describe, expect, it } from 'vitest';
import { DSpaceXmlValidator } from '../../src/conversion/DSpaceXmlValidator.js';
import { InvalidFileError, OutputValidationError } from '../../src/conversion/errors.js';

const VALID_XML = [
  '<?xml version="1.0"?>',
  '<input-forms>',
  '<form-definitions><form name="td"><page number="1" /></form></form-definitions>',
  '<form-map><name-map collection-handle="default" form-name="td" /></form-map>',
  '</input-forms>',
].join('\n');

function validate(xml: string, filename = 'input-forms.xml') {
  return () => DSpaceXmlValidator.validate(Buffer.from(xml), filename);
}

describe('DSpaceXmlValidator.validate', () => {
  it('aceita um input-forms DSpace 5 válido', () => {
    expect(validate(VALID_XML)).not.toThrow();
  });

  it('aceita o nome do arquivo sem diferenciar maiúsculas', () => {
    expect(validate(VALID_XML, 'INPUT-FORMS.XML')).not.toThrow();
  });

  it('rejeita nome de arquivo diferente de input-forms.xml', () => {
    expect(validate(VALID_XML, 'outro.xml')).toThrow(InvalidFileError);
  });

  it('rejeita nome com separador de pasta', () => {
    expect(validate(VALID_XML, '../input-forms.xml')).toThrow(InvalidFileError);
  });

  it('rejeita conteúdo menor que 100 bytes', () => {
    expect(validate('<input-forms />')).toThrow('muito pequeno');
  });

  it('rejeita XML mal formado', () => {
    expect(validate(VALID_XML.replace('</input-forms>', ''))).toThrow('bem-formado');
  });

  it('rejeita arquivo sem form-definitions nem form', () => {
    const xml = VALID_XML.replace(/<form-definitions>.*<\/form-definitions>/, '<other />');

    expect(validate(xml)).toThrow('estrutura DSpace 5');
  });

  it('rejeita arquivo sem form-map', () => {
    const xml = VALID_XML.replace(/<form-map>.*<\/form-map>/, '');

    expect(validate(xml)).toThrow('<form-map>');
  });

  it('rejeita conteúdo com script', () => {
    const xml = VALID_XML.replace('<page number="1" />', '<script>alert(1)</script>');

    expect(validate(xml)).toThrow('conteúdo suspeito');
  });

  it('rejeita atributo de evento como onclick', () => {
    const xml = VALID_XML.replace('<page number="1" />', '<page number="1" onclick="x()" />');

    expect(validate(xml)).toThrow('conteúdo suspeito');
  });

  it('rejeita payload base64 embutido como data URI', () => {
    const xml = VALID_XML.replace('<page number="1" />', '<page data="data:text/html;base64,PHNjcmlwdD4=" />');

    expect(validate(xml)).toThrow('conteúdo suspeito');
  });

  it('aceita atributos que terminam com "on" e textos com "base64" ou "retrieval("', () => {
    const xml = VALID_XML.replace(
      '<page number="1" />',
      '<page number="1" conversion="sim" /><field label="Codificado em base64 e retrieval(x)" />',
    );

    expect(validate(xml)).not.toThrow();
  });

  it('rejeita DTD externo por URL', () => {
    const xml = VALID_XML.replace('<?xml version="1.0"?>', '<!DOCTYPE input-forms SYSTEM "http://x/y.dtd">');

    expect(validate(xml)).toThrow('Referências de entidades externas');
  });

  it('aceita DOCTYPE com DTD local, como o DSpace exporta', () => {
    const xml = VALID_XML.replace('<?xml version="1.0"?>', '<!DOCTYPE input-forms SYSTEM "input-forms.dtd">');

    expect(validate(xml)).not.toThrow();
  });

  it('rejeita declaração de entidade', () => {
    const xml = VALID_XML.replace('<input-forms>', '<!DOCTYPE input-forms [<!ENTITY x "y">]>\n<input-forms>');

    expect(validate(xml)).toThrow('entidades');
  });

  it('rejeita raiz diferente de input-forms', () => {
    const xml = VALID_XML.replace(/<input-forms>/, '<outro>').replace('</input-forms>', '</outro>');

    expect(validate(xml)).toThrow('estrutura esperada de input-forms');
  });
});

describe('DSpaceXmlValidator.validateOutput', () => {
  it('aceita XML bem formado', () => {
    expect(() => DSpaceXmlValidator.validateOutput('<item-submission />')).not.toThrow();
  });

  it('rejeita XML mal formado com OutputValidationError', () => {
    expect(() => DSpaceXmlValidator.validateOutput('<item-submission>')).toThrow(OutputValidationError);
  });
});
